import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SupabaseClient } from '@supabase/supabase-js';
import {
  createSignedVideoUrl,
  deletePrivateVideoFiles,
  uploadPrivateThumbnailAsset,
} from '@/lib/storage';
import {
  buildDefaultPostSettings,
  composeInstagramCaption,
  INSTAGRAM_MAX_CAPTION,
  INSTAGRAM_MAX_HASHTAGS,
  isMissingScheduledPostsTableError,
  isSafeHttpsUrl,
  normalizeHashtags,
  normalizeYoutubeTags,
  PLATFORM_STATUS_LABELS,
  POST_STATUS_LABELS,
  PublishPlatform,
  ScheduledPostRow,
  ScheduledPostStatus,
  ThumbnailMode,
  validateScheduledPostInput,
  validateThumbnailUploadFile,
  YOUTUBE_MAX_DESCRIPTION,
  YOUTUBE_MAX_TITLE,
} from '@/scene/publishQueue';
import { sanitizeBeats, splitScriptToBeats } from '@/scene/timeline';
import { Beat, ExplainerVideoRow, VideoTempo } from '@/scene/types';
import {
  buildDutchScheduleCandidates,
  dutchInputToUtcIso,
  formatDutchDateTime,
} from '@/scene/viralEngine';
import CustomThumbnailCard from './CustomThumbnailCard';
import ThumbnailSelector, { ThumbnailCandidate } from './ThumbnailSelector';
import VideoPreviewPlayer from './VideoPreviewPlayer';
import {
  AlertTriangle,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Instagram,
  RefreshCw,
  RotateCcw,
  Send,
  Settings2,
  Trash2,
  Upload,
  XCircle,
  Youtube,
} from 'lucide-react';

interface Props {
  supabase: SupabaseClient | null;
  userId: string;
  localOnly: boolean;
  videos: ExplainerVideoRow[];
  onRefreshVideos: () => Promise<void>;
  onOpenSetup: () => void;
  onOpenEditor: (id: string) => void;
}

interface ConnectionStatusState {
  checked: boolean;
  loading: boolean;
  edgeDeployed: boolean;
  youtubeConnected: boolean;
  youtubeChannelTitle?: string | null;
  instagramConnected: boolean;
  instagramUsername?: string | null;
  warning?: string | null;
}

function localScheduleKey(userId: string): string {
  return `seriestudio_scheduled_posts_${userId || 'local'}`;
}

function readLocalScheduledPosts(userId: string): ScheduledPostRow[] {
  try {
    const raw = localStorage.getItem(localScheduleKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ScheduledPostRow[]) : [];
  } catch {
    return [];
  }
}

function writeLocalScheduledPosts(userId: string, rows: ScheduledPostRow[]): void {
  try {
    localStorage.setItem(localScheduleKey(userId), JSON.stringify(rows));
  } catch {
    /* localStorage niet beschikbaar */
  }
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality = 0.9): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
  });
}

function canvasToSmallPreviewUrl(canvas: HTMLCanvasElement, maxWidth = 220): string | null {
  try {
    const scale = Math.min(1, maxWidth / Math.max(1, canvas.width));
    const thumb = document.createElement('canvas');
    thumb.width = Math.max(1, Math.round(canvas.width * scale));
    thumb.height = Math.max(1, Math.round(canvas.height * scale));
    const ctx = thumb.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(canvas, 0, 0, thumb.width, thumb.height);
    return thumb.toDataURL('image/jpeg', 0.65);
  } catch {
    return null;
  }
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const [header, b64] = dataUrl.split(',');
    if (!header || !b64) return null;
    const mimeMatch = /data:([^;]+);/.exec(header);
    const mime = mimeMatch?.[1] || 'image/jpeg';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

function statusBadgeClass(status: ScheduledPostStatus): string {
  switch (status) {
    case 'posted':
      return 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300';
    case 'publishing':
      return 'border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300';
    case 'partial':
      return 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300';
    case 'failed':
      return 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300';
    case 'cancelled':
      return 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400';
    default:
      return 'border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/25 text-amber-900 dark:text-amber-200';
  }
}

function platformChipClass(status: ScheduledPostRow['youtube_status']): string {
  switch (status) {
    case 'posted':
    case 'scheduled':
      return 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300';
    case 'publishing':
      return 'border-sky-200 dark:border-sky-900 bg-sky-50/70 dark:bg-sky-950/30 text-sky-800 dark:text-sky-300';
    case 'failed':
      return 'border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 text-red-800 dark:text-red-300';
    case 'skipped':
      return 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-400 dark:text-slate-500';
    default:
      return 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300';
  }
}

export default function PostVideoTab({
  supabase,
  userId,
  localOnly,
  videos,
  onRefreshVideos,
  onOpenSetup,
  onOpenEditor,
}: Props) {
  const scheduleCandidates = useMemo(() => buildDutchScheduleCandidates(), []);

  // Ready videos first, then drafts/other so user can also prepare scheduling ahead of render
  const selectableVideos = useMemo(() => {
    const rank = (v: ExplainerVideoRow) => {
      if (v.final_video_path && v.status === 'ready') return 0;
      if (v.final_video_path) return 1;
      if (v.status === 'ready') return 2;
      if (v.status === 'posted') return 3;
      if (v.status === 'queued' || v.status === 'rendering' || v.status === 'voicing' || v.status === 'checking') return 4;
      return 5;
    };
    return [...videos].sort((a, b) => rank(a) - rank(b));
  }, [videos]);

  const [selectedVideoId, setSelectedVideoId] = useState<string>('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<PublishPlatform[]>(['youtube', 'instagram']);
  const [publishNow, setPublishNow] = useState(false);
  const [dutchTimeInput, setDutchTimeInput] = useState<string>(() => scheduleCandidates[0]?.dutchInput ?? '');
  const [customTimeMode, setCustomTimeMode] = useState(false);

  // Thumbnail controls
  const [thumbnailMode, setThumbnailMode] = useState<ThumbnailMode>('custom');
  const [selectedBeatThumb, setSelectedBeatThumb] = useState<ThumbnailCandidate | null>(null);
  const [uploadedThumbFile, setUploadedThumbFile] = useState<File | null>(null);
  const [uploadedThumbPreview, setUploadedThumbPreview] = useState<string | null>(null);
  const customThumbCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Platform settings
  const [ytTitle, setYtTitle] = useState('');
  const [ytDescription, setYtDescription] = useState('');
  const [ytTagsText, setYtTagsText] = useState('');
  const [ytPrivacy, setYtPrivacy] = useState<'private' | 'unlisted' | 'public'>('public');
  const [ytMadeForKids, setYtMadeForKids] = useState(false);
  const [ytPinnedComment, setYtPinnedComment] = useState('');

  const [igCaption, setIgCaption] = useState('');
  const [igHashtagsText, setIgHashtagsText] = useState('');
  const [igShareToFeed, setIgShareToFeed] = useState(true);
  const [igThumbOffsetMs, setIgThumbOffsetMs] = useState(0);

  // Media preview
  const [videoSignedUrl, setVideoSignedUrl] = useState<string | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);

  // Scheduled queue state
  const [posts, setPosts] = useState<ScheduledPostRow[]>([]);
  const [queueFilter, setQueueFilter] = useState<'all' | 'scheduled' | 'posted' | 'failed'>('all');
  const [missingTable, setMissingTable] = useState(false);
  const [loadingQueue, setLoadingQueue] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyPostId, setBusyPostId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [connStatus, setConnStatus] = useState<ConnectionStatusState>({
    checked: false,
    loading: false,
    edgeDeployed: false,
    youtubeConnected: false,
    instagramConnected: false,
  });

  // Select best initial video
  useEffect(() => {
    if (!selectedVideoId && selectableVideos.length > 0) {
      setSelectedVideoId(selectableVideos[0].id);
    } else if (selectedVideoId && !selectableVideos.some((v) => v.id === selectedVideoId)) {
      setSelectedVideoId(selectableVideos[0]?.id ?? '');
    }
  }, [selectableVideos, selectedVideoId]);

  const activeVideo = useMemo(
    () => selectableVideos.find((v) => v.id === selectedVideoId) ?? null,
    [selectableVideos, selectedVideoId],
  );

  const activeBeats: Beat[] = useMemo(() => {
    if (!activeVideo) return [];
    const fmt = activeVideo.format === '16:9' ? '16:9' : '9:16';
    const raw =
      Array.isArray(activeVideo.beats) && activeVideo.beats.length > 0
        ? activeVideo.beats
        : activeVideo.script?.trim()
          ? splitScriptToBeats(activeVideo.script, { format: fmt })
          : [];
    return sanitizeBeats(raw);
  }, [activeVideo]);

  const activeTempo: VideoTempo =
    activeVideo?.tempo === 'rustig' || activeVideo?.tempo === 'snel' ? activeVideo.tempo : 'normaal';
  const activeFormat = activeVideo?.format === '16:9' ? '16:9' : '9:16';
  const hasRenderedMp4 = Boolean(activeVideo?.final_video_path);

  // Fill sensible defaults when switching video
  useEffect(() => {
    if (!activeVideo) return;
    const defaults = buildDefaultPostSettings(activeVideo);
    setYtTitle(defaults.youtube.title);
    setYtDescription(defaults.youtube.description);
    setYtTagsText(defaults.youtube.tags.join(', '));
    setYtPrivacy(defaults.youtube.privacyStatus);
    setYtMadeForKids(defaults.youtube.madeForKids);
    setYtPinnedComment(defaults.youtube.pinnedComment ?? '');

    setIgCaption(defaults.instagram.caption);
    setIgHashtagsText(defaults.instagram.hashtags.map((h) => `#${h}`).join(' '));
    setIgShareToFeed(defaults.instagram.shareToFeed);
    setIgThumbOffsetMs(defaults.instagram.thumbOffsetMs ?? 0);
    setSelectedBeatThumb(null);
    setErrorMsg(null);
    setMessage(null);
  }, [activeVideo?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup uploaded thumbnail preview object URL
  useEffect(() => {
    return () => {
      if (uploadedThumbPreview) {
        URL.revokeObjectURL(uploadedThumbPreview);
      }
    };
  }, [uploadedThumbPreview]);

  // Signed MP4 URL for preview
  useEffect(() => {
    let mounted = true;
    setVideoFailed(false);
    if (!supabase || localOnly || !activeVideo?.final_video_path) {
      setVideoSignedUrl(null);
      return;
    }
    createSignedVideoUrl(supabase, activeVideo.final_video_path, 3600).then((url) => {
      if (mounted) setVideoSignedUrl(url);
    });
    return () => {
      mounted = false;
    };
  }, [supabase, localOnly, activeVideo?.final_video_path]);

  const handleCanvasChange = useCallback((canvas: HTMLCanvasElement | null) => {
    customThumbCanvasRef.current = canvas;
  }, []);

  const loadScheduledPosts = useCallback(async () => {
    const locals = readLocalScheduledPosts(userId);
    if (!supabase || localOnly) {
      setPosts(locals);
      setMissingTable(false);
      return;
    }
    setLoadingQueue(true);
    try {
      const { data, error } = await supabase
        .from('scheduled_posts')
        .select('*')
        .order('scheduled_at', { ascending: false })
        .limit(100);
      if (error) {
        if (isMissingScheduledPostsTableError(error.message)) {
          setMissingTable(true);
        }
        setPosts(locals);
      } else {
        setMissingTable(false);
        const rows = ((data ?? []) as ScheduledPostRow[]).map((r) => ({
          ...r,
          platforms: Array.isArray(r.platforms) ? r.platforms : ['youtube', 'instagram'],
        }));
        setPosts(rows);
      }
    } catch {
      setPosts(locals);
    } finally {
      setLoadingQueue(false);
    }
  }, [supabase, localOnly, userId]);

  const checkConnections = useCallback(async () => {
    if (!supabase || localOnly) {
      setConnStatus({
        checked: true,
        loading: false,
        edgeDeployed: false,
        youtubeConnected: false,
        instagramConnected: false,
        warning: 'Log in met Supabase om de echte YouTube- en Instagram-koppeling te controleren.',
      });
      return;
    }
    setConnStatus((prev) => ({ ...prev, loading: true, warning: null }));
    try {
      const { data, error } = await supabase.functions.invoke<{
        youtubeConnected?: boolean;
        youtubeChannelTitle?: string | null;
        instagramConnected?: boolean;
        instagramUsername?: string | null;
      }>('check-publish-connections', { body: {} });

      if (error || !data) {
        setConnStatus({
          checked: true,
          loading: false,
          edgeDeployed: false,
          youtubeConnected: false,
          instagramConnected: false,
          warning:
            'Live statuscheck vereist de Edge Function "check-publish-connections" (zie Setup). De geplande worker gebruikt je GitHub Secrets.',
        });
        return;
      }

      setConnStatus({
        checked: true,
        loading: false,
        edgeDeployed: true,
        youtubeConnected: Boolean(data.youtubeConnected),
        youtubeChannelTitle: data.youtubeChannelTitle ?? null,
        instagramConnected: Boolean(data.instagramConnected),
        instagramUsername: data.instagramUsername ?? null,
      });
    } catch {
      setConnStatus({
        checked: true,
        loading: false,
        edgeDeployed: false,
        youtubeConnected: false,
        instagramConnected: false,
        warning: 'Kon verbindingsstatus nu niet ophalen. Controleer Setup → YouTube & Instagram.',
      });
    }
  }, [supabase, localOnly]);

  useEffect(() => {
    void loadScheduledPosts();
    void checkConnections();
  }, [loadScheduledPosts, checkConnections]);

  const scheduledUtcIso = useMemo(
    () => (publishNow ? new Date().toISOString() : dutchInputToUtcIso(dutchTimeInput)),
    [publishNow, dutchTimeInput],
  );
  const scheduledDutchLabel = useMemo(
    () => (publishNow ? 'Direct (eerste worker-run)' : formatDutchDateTime(scheduledUtcIso)),
    [publishNow, scheduledUtcIso],
  );

  const parsedHashtags = useMemo(() => normalizeHashtags(igHashtagsText), [igHashtagsText]);
  const parsedYtTags = useMemo(() => normalizeYoutubeTags(ytTagsText), [ytTagsText]);
  const composedIgCaption = useMemo(
    () => composeInstagramCaption(igCaption, parsedHashtags),
    [igCaption, parsedHashtags],
  );

  const videosById = useMemo(() => {
    const map = new Map<string, ExplainerVideoRow>();
    for (const v of videos) map.set(v.id, v);
    return map;
  }, [videos]);

  const filteredPosts = useMemo(() => {
    if (queueFilter === 'all') return posts;
    if (queueFilter === 'scheduled') {
      return posts.filter((p) => p.status === 'scheduled' || p.status === 'publishing');
    }
    if (queueFilter === 'posted') {
      return posts.filter((p) => p.status === 'posted');
    }
    return posts.filter((p) => p.status === 'failed' || p.status === 'partial');
  }, [posts, queueFilter]);

  function togglePlatform(platform: PublishPlatform) {
    setSelectedPlatforms((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform],
    );
  }

  function handleThumbUploadChange(file: File | undefined) {
    if (!file) return;
    setErrorMsg(null);
    const valErr = validateThumbnailUploadFile(file);
    if (valErr) {
      setErrorMsg(valErr);
      return;
    }
    if (uploadedThumbPreview) {
      URL.revokeObjectURL(uploadedThumbPreview);
    }
    setUploadedThumbFile(file);
    setUploadedThumbPreview(URL.createObjectURL(file));
    setThumbnailMode('upload');
  }

  function handleCopyYoutubeToInstagram() {
    const parts = [ytTitle.trim(), ytDescription.trim()].filter(Boolean);
    const combined = parts.join('\n\n').replace(/#\S+/g, '').trim();
    setIgCaption(combined.slice(0, INSTAGRAM_MAX_CAPTION));
    if (parsedYtTags.length > 0 && !igHashtagsText.trim()) {
      setIgHashtagsText(parsedYtTags.map((t) => `#${t.replace(/\s+/g, '')}`).join(' '));
    }
  }

  async function handleSchedulePost() {
    setErrorMsg(null);
    setMessage(null);

    const validation = validateScheduledPostInput({
      videoId: selectedVideoId,
      platforms: selectedPlatforms,
      publishNow,
      scheduledAtIso: scheduledUtcIso,
      hasRenderedMp4,
      youtube: {
        title: ytTitle,
        description: ytDescription,
        tags: parsedYtTags,
        privacyStatus: ytPrivacy,
        madeForKids: ytMadeForKids,
        pinnedComment: ytPinnedComment,
      },
      instagram: {
        caption: igCaption,
        hashtags: parsedHashtags,
        shareToFeed: igShareToFeed,
        thumbOffsetMs: igThumbOffsetMs,
      },
    });

    if (!validation.valid) {
      setErrorMsg(validation.errors[0]);
      return;
    }

    if (!activeVideo) return;
    setSubmitting(true);
    try {
      let thumbBlob: Blob | null = null;
      let thumbMime = 'image/jpeg';
      let thumbExt: 'jpg' | 'png' | 'webp' = 'jpg';
      let localThumbPreview: string | null = null;

      if (thumbnailMode === 'custom' && customThumbCanvasRef.current) {
        thumbBlob = await canvasToJpegBlob(customThumbCanvasRef.current, 0.9);
        thumbMime = 'image/jpeg';
        thumbExt = 'jpg';
        if (thumbBlob) {
          localThumbPreview = canvasToSmallPreviewUrl(customThumbCanvasRef.current, 220);
        }
      } else if (thumbnailMode === 'beat' && selectedBeatThumb?.dataUrl) {
        thumbBlob = dataUrlToBlob(selectedBeatThumb.dataUrl);
        thumbMime = 'image/jpeg';
        thumbExt = 'jpg';
        localThumbPreview = selectedBeatThumb.dataUrl;
      } else if (thumbnailMode === 'upload' && uploadedThumbFile) {
        thumbBlob = uploadedThumbFile;
        thumbMime = uploadedThumbFile.type || 'image/jpeg';
        thumbExt =
          thumbMime === 'image/png' ? 'png' : thumbMime === 'image/webp' ? 'webp' : 'jpg';
      }

      const ytSelected = selectedPlatforms.includes('youtube');
      const igSelected = selectedPlatforms.includes('instagram');
      const ytSettings = {
        title: ytTitle.trim(),
        description: ytDescription.trim(),
        tags: parsedYtTags,
        privacyStatus: ytPrivacy,
        madeForKids: ytMadeForKids,
        pinnedComment: ytPinnedComment.trim(),
      };
      const igSettings = {
        caption: igCaption.trim(),
        hashtags: parsedHashtags,
        shareToFeed: igShareToFeed,
        thumbOffsetMs: Math.max(0, Math.round(igThumbOffsetMs || 0)),
      };

      const platformSummary =
        ytSelected && igSelected
          ? 'YouTube en Instagram'
          : ytSelected
            ? 'YouTube'
            : 'Instagram';

      if (supabase && !localOnly && !missingTable) {
        let uploadedThumbPath: string | null = null;
        if (thumbBlob) {
          uploadedThumbPath = await uploadPrivateThumbnailAsset(
            supabase,
            userId,
            activeVideo.id,
            thumbBlob,
            thumbMime,
            thumbExt,
          );
        }

        const { error: insErr } = await supabase.from('scheduled_posts').insert({
          user_id: userId,
          video_id: activeVideo.id,
          platforms: selectedPlatforms,
          scheduled_at: scheduledUtcIso,
          publish_now: publishNow,
          timezone: 'Europe/Amsterdam',
          status: 'scheduled',
          thumbnail_mode: thumbnailMode,
          thumbnail_beat_index: selectedBeatThumb?.beatIndex ?? 0,
          thumbnail_path: uploadedThumbPath,
          youtube_settings: ytSettings,
          instagram_settings: igSettings,
          youtube_status: ytSelected ? 'pending' : 'skipped',
          instagram_status: igSelected ? 'pending' : 'skipped',
        });

        if (insErr) {
          if (uploadedThumbPath) {
            await deletePrivateVideoFiles(supabase, [uploadedThumbPath]).catch(() => undefined);
          }
          if (isMissingScheduledPostsTableError(insErr.message)) {
            setMissingTable(true);
            throw new Error(
              'De tabel scheduled_posts staat nog niet in Supabase. Kopieer de SQL bij Setup en voer die éénmalig uit in Supabase → SQL Editor.',
            );
          }
          throw new Error(insErr.message);
        }

        await loadScheduledPosts();
        await onRefreshVideos();
        setMessage(
          publishNow
            ? `In de publicatiewachtrij gezet voor ${platformSummary}. De geplande omgeving pakt deze automatisch op.`
            : `Ingepland voor ${platformSummary} op ${scheduledDutchLabel} (Nederlandse tijd).`,
        );
      } else {
        const nowIso = new Date().toISOString();
        const localRow: ScheduledPostRow = {
          id:
            typeof crypto !== 'undefined' && 'randomUUID' in crypto
              ? crypto.randomUUID()
              : `sched_${Date.now()}`,
          user_id: userId,
          video_id: activeVideo.id,
          platforms: selectedPlatforms,
          scheduled_at: scheduledUtcIso,
          publish_now: publishNow,
          timezone: 'Europe/Amsterdam',
          status: 'scheduled',
          thumbnail_mode: thumbnailMode,
          thumbnail_beat_index: selectedBeatThumb?.beatIndex ?? 0,
          thumbnail_path: null,
          youtube_settings: ytSettings,
          instagram_settings: igSettings,
          youtube_status: ytSelected ? 'pending' : 'skipped',
          instagram_status: igSelected ? 'pending' : 'skipped',
          youtube_video_id: null,
          youtube_url: null,
          youtube_error: null,
          instagram_media_id: null,
          instagram_permalink: null,
          instagram_error: null,
          created_at: nowIso,
          updated_at: nowIso,
          video_title: activeVideo.title || 'Naamloze video',
          thumbnail_preview_url: localThumbPreview,
        };
        const next = [localRow, ...readLocalScheduledPosts(userId)];
        writeLocalScheduledPosts(userId, next);
        setPosts(next);
        setMessage(
          `Lokaal opgeslagen voor ${platformSummary} (${scheduledDutchLabel}). Log in met Supabase om automatisch te laten posten.`,
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Inplannen mislukt.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelPost(post: ScheduledPostRow) {
    setBusyPostId(post.id);
    setErrorMsg(null);
    try {
      if (supabase && !localOnly && !missingTable) {
        const { error } = await supabase
          .from('scheduled_posts')
          .update({ status: 'cancelled' })
          .eq('id', post.id);
        if (error) throw new Error(error.message);
        await loadScheduledPosts();
      } else {
        const next = posts.map((p) => (p.id === post.id ? { ...p, status: 'cancelled' as const } : p));
        writeLocalScheduledPosts(userId, next);
        setPosts(next);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Annuleren mislukt.');
    } finally {
      setBusyPostId(null);
    }
  }

  async function handleRetryPost(post: ScheduledPostRow) {
    setBusyPostId(post.id);
    setErrorMsg(null);
    try {
      const nextYt =
        post.platforms.includes('youtube') && post.youtube_status === 'failed'
          ? 'pending'
          : post.youtube_status;
      const nextIg =
        post.platforms.includes('instagram') && post.instagram_status === 'failed'
          ? 'pending'
          : post.instagram_status;
      const patch = {
        status: 'scheduled' as const,
        youtube_status: nextYt,
        instagram_status: nextIg,
        youtube_error: nextYt === 'pending' ? null : post.youtube_error,
        instagram_error: nextIg === 'pending' ? null : post.instagram_error,
      };
      if (supabase && !localOnly && !missingTable) {
        const { error } = await supabase
          .from('scheduled_posts')
          .update(patch)
          .eq('id', post.id);
        if (error) throw new Error(error.message);
        await loadScheduledPosts();
        setMessage('Opnieuw in de publicatiewachtrij gezet.');
      } else {
        const next = posts.map((p) => (p.id === post.id ? { ...p, ...patch } : p));
        writeLocalScheduledPosts(userId, next);
        setPosts(next);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Opnieuw proberen mislukt.');
    } finally {
      setBusyPostId(null);
    }
  }

  async function handleDeletePost(post: ScheduledPostRow) {
    setBusyPostId(post.id);
    setErrorMsg(null);
    try {
      if (supabase && !localOnly && !missingTable) {
        if (post.thumbnail_path) {
          await deletePrivateVideoFiles(supabase, [post.thumbnail_path]).catch(() => undefined);
        }
        const { error } = await supabase.from('scheduled_posts').delete().eq('id', post.id);
        if (error) throw new Error(error.message);
        await loadScheduledPosts();
      } else {
        const next = posts.filter((p) => p.id !== post.id);
        writeLocalScheduledPosts(userId, next);
        setPosts(next);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Verwijderen mislukt.');
    } finally {
      setBusyPostId(null);
    }
  }

  const primaryButtonLabel = useMemo(() => {
    const hasYt = selectedPlatforms.includes('youtube');
    const hasIg = selectedPlatforms.includes('instagram');
    const target =
      hasYt && hasIg ? 'YouTube & Instagram' : hasYt ? 'YouTube' : hasIg ? 'Instagram' : 'platform';
    return publishNow ? `Direct in wachtrij voor ${target}` : `Inplannen voor ${target}`;
  }, [selectedPlatforms, publishNow]);

  return (
    <div className="space-y-6">
      {/* Header card */}
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Send className="h-5 w-5 text-slate-900 dark:text-[#F4E34A]" />
            Video posten
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Kies je video, thumbnail, datum &amp; tijd en post automatisch naar YouTube en Instagram Reels.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              connStatus.youtubeConnected
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Youtube className="h-3.5 w-3.5 shrink-0" />
            <span>
              YouTube:{' '}
              {connStatus.youtubeConnected
                ? connStatus.youtubeChannelTitle || 'Gekoppeld'
                : connStatus.edgeDeployed
                  ? 'Niet ingesteld'
                  : 'Via Setup / Secrets'}
            </span>
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium ${
              connStatus.instagramConnected
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Instagram className="h-3.5 w-3.5 shrink-0" />
            <span>
              Instagram:{' '}
              {connStatus.instagramConnected
                ? connStatus.instagramUsername
                  ? `@${connStatus.instagramUsername}`
                  : 'Gekoppeld'
                : connStatus.edgeDeployed
                  ? 'Niet ingesteld'
                  : 'Via Setup / Secrets'}
            </span>
          </span>
          <button
            type="button"
            onClick={() => void checkConnections()}
            disabled={connStatus.loading}
            aria-label="Controleer koppelingen"
            className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${connStatus.loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onOpenSetup}
            className="min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5"
          >
            <Settings2 className="h-3.5 w-3.5" />
            Koppelingen
          </button>
        </div>
      </div>

      {missingTable && !localOnly && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            De Supabase-tabel <code className="font-mono font-semibold">scheduled_posts</code> ontbreekt nog. Kopieer de bijgewerkte SQL bij Setup en voer die éénmalig uit zodat de omgeving automatisch kan posten.
          </span>
          <button
            type="button"
            onClick={onOpenSetup}
            className="font-semibold underline whitespace-nowrap"
          >
            Open Setup
          </button>
        </div>
      )}

      {message && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs text-red-800 dark:text-red-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Composer */}
      {selectableVideos.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
          <Film className="h-8 w-8 mx-auto text-slate-400" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            Nog geen video’s beschikbaar
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Maak en render eerst een video bij <strong>Nieuwe video</strong> of <strong>Video’s</strong>. Daarna plan je hem hier in voor YouTube en Instagram.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: Video + Thumbnail selection */}
          <div className="lg:col-span-5 space-y-5">
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 dark:bg-[#F4E34A] text-[11px] font-bold text-white dark:text-[#07080c]">
                    1
                  </span>
                  Kies video
                </h2>
                {activeVideo && (
                  <button
                    type="button"
                    onClick={() => onOpenEditor(activeVideo.id)}
                    className="text-[11px] font-semibold text-slate-600 dark:text-[#F4E34A] hover:underline"
                  >
                    Open in editor →
                  </button>
                )}
              </div>

              <select
                aria-label="Kies video om te posten"
                value={selectedVideoId}
                onChange={(e) => setSelectedVideoId(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-medium text-slate-900 dark:text-white"
              >
                {selectableVideos.map((v) => {
                  const mp4Tag = v.final_video_path ? 'MP4 klaar' : 'Concept';
                  return (
                    <option key={v.id} value={v.id}>
                      [{mp4Tag}] {v.title || 'Naamloze video'} ({v.format})
                    </option>
                  );
                })}
              </select>

              {activeVideo && (
                <>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 font-mono text-slate-700 dark:text-slate-200">
                      {activeFormat}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 font-medium ${
                        hasRenderedMp4
                          ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                          : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {hasRenderedMp4 ? 'MP4 gereed voor upload' : 'Nog niet gerenderd (concept)'}
                    </span>
                  </div>

                  {videoSignedUrl && !videoFailed ? (
                    <video
                      controls
                      playsInline
                      src={videoSignedUrl}
                      onError={() => setVideoFailed(true)}
                      className={`w-full rounded-xl bg-black ${
                        activeFormat === '16:9' ? 'aspect-video' : 'aspect-[9/16] max-h-[380px] mx-auto'
                      }`}
                    />
                  ) : (
                    <VideoPreviewPlayer
                      format={activeFormat}
                      beats={activeBeats}
                      tempo={activeTempo}
                      beatDurations={
                        Array.isArray(activeVideo.beat_durations) &&
                        activeVideo.beat_durations.length === activeBeats.length
                          ? activeVideo.beat_durations
                          : undefined
                      }
                      voiceoverUrl={null}
                      whisperWords={[]}
                    />
                  )}
                  {!hasRenderedMp4 && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">
                      Tip: Je kunt deze planning alvast klaarzetten. Render de video in de editor zodat de worker de MP4 op tijd naar YouTube en Instagram kan sturen.
                    </p>
                  )}
                </>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 dark:bg-[#F4E34A] text-[11px] font-bold text-white dark:text-[#07080c]">
                    2
                  </span>
                  Kies thumbnail
                </h2>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Wordt gebruikt voor YT &amp; IG cover
                </span>
              </div>

              <div role="group" aria-label="Thumbnail bron" className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'custom', label: 'Ontwerp' },
                    { id: 'beat', label: 'Uit video' },
                    { id: 'upload', label: 'Eigen beeld' },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setThumbnailMode(mode.id)}
                    className={`min-h-[36px] rounded-xl border px-2 text-xs font-semibold transition-colors ${
                      thumbnailMode === mode.id
                        ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {activeVideo && thumbnailMode === 'custom' && (
                <CustomThumbnailCard
                  title={ytTitle || activeVideo.title || 'Nieuwe uitlegvideo'}
                  script={activeVideo.script || ''}
                  format={activeFormat}
                  compact
                  defaultGender="boy"
                  defaultSecondGender={activeVideo.render_progress?.default_character_b}
                  onCanvasChange={handleCanvasChange}
                />
              )}

              {activeVideo && thumbnailMode === 'beat' && (
                <ThumbnailSelector
                  beats={activeBeats}
                  format={activeFormat}
                  tempo={activeTempo}
                  beatDurations={activeVideo.beat_durations}
                  mode="top3"
                  selectedBeatIndex={selectedBeatThumb?.beatIndex ?? null}
                  onSelect={setSelectedBeatThumb}
                />
              )}

              {thumbnailMode === 'upload' && (
                <div className="space-y-3">
                  <label className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 p-5 text-center cursor-pointer hover:border-slate-400 dark:hover:border-slate-500 transition-colors">
                    <Upload className="h-6 w-6 text-slate-400 mb-1.5" />
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      {uploadedThumbFile ? uploadedThumbFile.name : 'Klik om PNG/JPG/WebP te kiezen'}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      Maximaal 5 MB · aanbevolen 1080×1920 (9:16) of 1280×720 (16:9)
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => handleThumbUploadChange(e.target.files?.[0])}
                    />
                  </label>
                  {uploadedThumbPreview && (
                    <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-black">
                      <img
                        src={uploadedThumbPreview}
                        alt="Gekozen thumbnail voorbeeld"
                        className="w-full max-h-64 object-contain mx-auto"
                      />
                    </div>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* RIGHT: Platforms + Schedule + Settings */}
          <div className="lg:col-span-7 space-y-5">
            {/* Platforms */}
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 dark:bg-[#F4E34A] text-[11px] font-bold text-white dark:text-[#07080c]">
                  3
                </span>
                Waar wil je posten?
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  aria-pressed={selectedPlatforms.includes('youtube')}
                  onClick={() => togglePlatform('youtube')}
                  className={`rounded-xl border p-4 text-left transition-colors flex items-start justify-between gap-3 ${
                    selectedPlatforms.includes('youtube')
                      ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-50 dark:bg-slate-800/80'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-400'
                  }`}
                >
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                      <Youtube className="h-4 w-4 text-red-600 dark:text-red-400" />
                      YouTube
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {activeFormat === '9:16' ? 'YouTube Short' : 'Reguliere video'} + eigen thumbnail
                    </p>
                  </div>
                  <span
                    className={`h-5 w-5 rounded-full border flex items-center justify-center shrink-0 ${
                      selectedPlatforms.includes('youtube')
                        ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {selectedPlatforms.includes('youtube') && <Check className="h-3 w-3 stroke-[3]" />}
                  </span>
                </button>

                <button
                  type="button"
                  aria-pressed={selectedPlatforms.includes('instagram')}
                  onClick={() => togglePlatform('instagram')}
                  className={`rounded-xl border p-4 text-left transition-colors flex items-start justify-between gap-3 ${
                    selectedPlatforms.includes('instagram')
                      ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-50 dark:bg-slate-800/80'
                      : 'border-slate-200 dark:border-slate-700 hover:border-slate-400'
                  }`}
                >
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                      <Instagram className="h-4 w-4 text-pink-600 dark:text-pink-400" />
                      Instagram
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Instagram Reel + cover-afbeelding
                    </p>
                  </div>
                  <span
                    className={`h-5 w-5 rounded-full border flex items-center justify-center shrink-0 ${
                      selectedPlatforms.includes('instagram')
                        ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                        : 'border-slate-300 dark:border-slate-600'
                    }`}
                  >
                    {selectedPlatforms.includes('instagram') && <Check className="h-3 w-3 stroke-[3]" />}
                  </span>
                </button>
              </div>
            </section>

            {/* Date & Time */}
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 dark:bg-[#F4E34A] text-[11px] font-bold text-white dark:text-[#07080c]">
                    4
                  </span>
                  Publicatietijd (Nederlandse tijd)
                </h2>
                <div role="group" aria-label="Timing kiezen" className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5">
                  <button
                    type="button"
                    onClick={() => setPublishNow(false)}
                    className={`min-h-[30px] rounded-lg px-2.5 text-[11px] font-semibold ${
                      !publishNow
                        ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Inplannen
                  </button>
                  <button
                    type="button"
                    onClick={() => setPublishNow(true)}
                    className={`min-h-[30px] rounded-lg px-2.5 text-[11px] font-semibold ${
                      publishNow
                        ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Direct posten
                  </button>
                </div>
              </div>

              {!publishNow ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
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
                          className={`text-left rounded-xl border p-2.5 text-[11px] space-y-0.5 transition-colors ${
                            active
                              ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-50 dark:bg-slate-800'
                              : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <p className="font-semibold text-slate-900 dark:text-white truncate">
                            {idx === 0 ? '★ ' : ''}{slot.slotName}
                          </p>
                          <p className="font-mono text-slate-600 dark:text-slate-300 text-[10px]">
                            {slot.dutchLabel}
                          </p>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setCustomTimeMode(true)}
                      className={`text-left rounded-xl border p-2.5 text-[11px] space-y-0.5 transition-colors ${
                        customTimeMode || !scheduleCandidates.slice(0, 3).some((s) => s.dutchInput === dutchTimeInput)
                          ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-50 dark:bg-slate-800'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <p className="font-semibold text-slate-900 dark:text-white">Zelf kiezen</p>
                      <p className="text-slate-500 dark:text-slate-400 text-[10px]">Eigen datum &amp; tijd</p>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200">
                      <CalendarClock className="h-4 w-4 text-slate-500 shrink-0" />
                      <input
                        type="datetime-local"
                        aria-label="Geplande datum en tijd (Nederlandse tijd)"
                        value={dutchTimeInput}
                        onChange={(e) => {
                          setCustomTimeMode(true);
                          setDutchTimeInput(e.target.value);
                        }}
                        className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-mono text-slate-900 dark:text-white"
                      />
                    </label>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Europe/Amsterdam · Gekozen: <strong>{scheduledDutchLabel}</strong>
                    </span>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-600 dark:text-slate-300 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3">
                  De video wordt direct in de wachtrij gezet en bij de eerstvolgende run van de publicatie-worker naar de gekozen platforms geüpload.
                </p>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                YouTube ondersteunt directe planning op het platform zelf. Instagram Reels worden door de omgevings-worker automatisch geplaatst zodra het geplande tijdstip bereikt is.
              </p>
            </section>

            {/* YouTube Settings */}
            {selectedPlatforms.includes('youtube') && (
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Youtube className="h-4 w-4 text-red-600 dark:text-red-400" />
                    YouTube-instellingen
                  </h2>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">
                    {ytTitle.length}/{YOUTUBE_MAX_TITLE}
                  </span>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">Titel</span>
                  <input
                    type="text"
                    maxLength={YOUTUBE_MAX_TITLE}
                    value={ytTitle}
                    onChange={(e) => setYtTitle(e.target.value)}
                    placeholder="Titel van de YouTube-video of Short"
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-medium text-slate-900 dark:text-white"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      Beschrijving
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      {ytDescription.length}/{YOUTUBE_MAX_DESCRIPTION}
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={YOUTUBE_MAX_DESCRIPTION}
                    value={ytDescription}
                    onChange={(e) => setYtDescription(e.target.value)}
                    placeholder="Beschrijving + eventuele hashtags"
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      Tags (komma-gescheiden)
                    </span>
                    <input
                      type="text"
                      value={ytTagsText}
                      onChange={(e) => setYtTagsText(e.target.value)}
                      placeholder="shorts, psychologie, mindset"
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white"
                    />
                  </label>

                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      Zichtbaarheid
                    </span>
                    <select
                      aria-label="YouTube zichtbaarheid"
                      value={ytPrivacy}
                      onChange={(e) =>
                        setYtPrivacy(e.target.value as 'private' | 'unlisted' | 'public')
                      }
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white"
                    >
                      <option value="public">Openbaar (Public)</option>
                      <option value="unlisted">Verborgen (Unlisted)</option>
                      <option value="private">Privé (Private)</option>
                    </select>
                  </label>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Vastgezette reactie (optioneel)
                  </span>
                  <input
                    type="text"
                    value={ytPinnedComment}
                    onChange={(e) => setYtPinnedComment(e.target.value)}
                    placeholder="Bijv. Herken je dit? Laat het weten."
                    className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white"
                  />
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ytMadeForKids}
                    onChange={(e) => setYtMadeForKids(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-600"
                  />
                  <span>Gemaakt voor kinderen (Made for Kids)</span>
                </label>
              </section>
            )}

            {/* Instagram Settings */}
            {selectedPlatforms.includes('instagram') && (
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Instagram className="h-4 w-4 text-pink-600 dark:text-pink-400" />
                    Instagram Reels-instellingen
                  </h2>
                  <button
                    type="button"
                    onClick={handleCopyYoutubeToInstagram}
                    className="text-[11px] font-semibold text-slate-600 dark:text-[#F4E34A] hover:underline"
                  >
                    Neem tekst over uit YouTube
                  </button>
                </div>

                <label className="block space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      Bijschrift (Caption)
                    </span>
                    <span
                      className={`text-[10px] font-mono tabular-nums ${
                        composedIgCaption.length > INSTAGRAM_MAX_CAPTION
                          ? 'text-red-600 dark:text-red-400 font-bold'
                          : 'text-slate-400'
                      }`}
                    >
                      {composedIgCaption.length}/{INSTAGRAM_MAX_CAPTION}
                    </span>
                  </div>
                  <textarea
                    rows={4}
                    value={igCaption}
                    onChange={(e) => setIgCaption(e.target.value)}
                    placeholder="Schrijf hier het bijschrift voor je Instagram Reel..."
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </label>

                <label className="block space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      Hashtags
                    </span>
                    <span className="text-[10px] font-mono tabular-nums text-slate-400">
                      {parsedHashtags.length}/{INSTAGRAM_MAX_HASHTAGS}
                    </span>
                  </div>
                  <input
                    type="text"
                    value={igHashtagsText}
                    onChange={(e) => setIgHashtagsText(e.target.value)}
                    placeholder="#reels #psychologie #mindset"
                    className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs text-slate-900 dark:text-white"
                  />
                </label>

                <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={igShareToFeed}
                      onChange={(e) => setIgShareToFeed(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-600"
                    />
                    <span>Ook delen op profielraster (Share to Feed)</span>
                  </label>

                  <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                    <span>Fallback cover-offset (ms):</span>
                    <input
                      type="number"
                      min={0}
                      max={600000}
                      step={500}
                      value={igThumbOffsetMs}
                      onChange={(e) => setIgThumbOffsetMs(Number(e.target.value) || 0)}
                      className="w-24 min-h-[34px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs font-mono text-slate-900 dark:text-white"
                    />
                  </label>
                </div>
              </section>
            )}

            {/* Submit */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-0.5">
                <p className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-slate-500" />
                  {scheduledDutchLabel}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
                  <ImageIcon className="h-3 w-3" />
                  Thumbnail:{' '}
                  {thumbnailMode === 'custom'
                    ? 'Eigen ontwerp'
                    : thumbnailMode === 'beat'
                      ? selectedBeatThumb?.label || 'Frame uit video'
                      : uploadedThumbFile?.name || 'Eigen upload (kies bestand)'}
                </p>
              </div>
              <button
                type="button"
                disabled={submitting || selectedPlatforms.length === 0 || !activeVideo}
                onClick={() => void handleSchedulePost()}
                className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-50"
              >
                <Send className="h-4 w-4 shrink-0" />
                <span>{submitting ? 'Bezig met inplannen…' : primaryButtonLabel}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Scheduled & Posted Queue */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Geplande &amp; geposte video’s ({posts.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Overzicht van alle automatische uploads naar YouTube en Instagram.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div role="group" aria-label="Filter publicaties" className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5">
              {(
                [
                  { id: 'all', label: 'Alle' },
                  { id: 'scheduled', label: 'Gepland' },
                  { id: 'posted', label: 'Gepost' },
                  { id: 'failed', label: 'Fout' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setQueueFilter(f.id)}
                  className={`min-h-[30px] rounded-lg px-2.5 text-xs font-semibold ${
                    queueFilter === f.id
                      ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void loadScheduledPosts()}
              disabled={loadingQueue}
              aria-label="Ververs publicatiewachtrij"
              className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingQueue ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {filteredPosts.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Nog geen geplande of geposte items in deze weergave.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            {filteredPosts.map((post) => {
              const linkedVideo = videosById.get(post.video_id);
              const title =
                post.youtube_settings?.title ||
                linkedVideo?.title ||
                post.video_title ||
                'Video';
              const canRetry =
                post.status === 'failed' || post.status === 'partial';
              const canCancel =
                post.status === 'scheduled' &&
                post.youtube_status !== 'posted' &&
                post.instagram_status !== 'posted';

              return (
                <div
                  key={post.id}
                  className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {title}
                      </p>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClass(post.status)}`}
                      >
                        {POST_STATUS_LABELS[post.status]}
                      </span>
                    </div>

                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                      {post.publish_now ? 'Direct in wachtrij' : formatDutchDateTime(post.scheduled_at)} (NL)
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {post.platforms.includes('youtube') && (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${platformChipClass(post.youtube_status)}`}
                        >
                          <Youtube className="h-3 w-3 shrink-0" />
                          <span>YT: {PLATFORM_STATUS_LABELS[post.youtube_status]}</span>
                          {isSafeHttpsUrl(post.youtube_url) && (
                            <a
                              href={post.youtube_url!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 underline ml-1"
                            >
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </span>
                      )}

                      {post.platforms.includes('instagram') && (
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium ${platformChipClass(post.instagram_status)}`}
                        >
                          <Instagram className="h-3 w-3 shrink-0" />
                          <span>IG: {PLATFORM_STATUS_LABELS[post.instagram_status]}</span>
                          {isSafeHttpsUrl(post.instagram_permalink) && (
                            <a
                              href={post.instagram_permalink!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-0.5 underline ml-1"
                            >
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          )}
                        </span>
                      )}
                    </div>

                    {(post.youtube_error || post.instagram_error) && (
                      <div className="text-[11px] text-red-700 dark:text-red-300 space-y-0.5 pt-1">
                        {post.youtube_error && <p>YouTube: {post.youtube_error}</p>}
                        {post.instagram_error && <p>Instagram: {post.instagram_error}</p>}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canRetry && (
                      <button
                        type="button"
                        disabled={busyPostId === post.id}
                        onClick={() => void handleRetryPost(post)}
                        className="min-h-[34px] rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Opnieuw
                      </button>
                    )}
                    {canCancel && (
                      <button
                        type="button"
                        disabled={busyPostId === post.id}
                        onClick={() => void handleCancelPost(post)}
                        className="min-h-[34px] rounded-lg border border-amber-300 dark:border-amber-800 px-2.5 text-xs font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 inline-flex items-center gap-1 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Annuleer
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyPostId === post.id}
                      onClick={() => void handleDeletePost(post)}
                      aria-label={`Verwijder planning ${title}`}
                      className="min-h-[34px] rounded-lg border border-red-200 dark:border-red-900/70 px-2.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Verwijder
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
