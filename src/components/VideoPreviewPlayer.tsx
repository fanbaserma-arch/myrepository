import { useEffect, useMemo, useRef, useState } from 'react';
import StageScene from '@/scene/StageScene';
import { buildSceneTimeline, findBeatAtFrame, FPS } from '@/scene/timeline';
import { buildBeatFallbackWords, findActiveCaptionChunk } from '@/scene/captionChunks';
import { exportCodedTimelineToVideo, triggerBlobDownload } from '@/scene/browserVideoExporter';
import { Beat, VideoFormat, VideoTempo, WhisperWord } from '@/scene/types';
import { Download, Loader2, Pause, Play, RotateCcw } from 'lucide-react';

interface Props {
  title?: string;
  format: VideoFormat;
  beats: Beat[];
  tempo: VideoTempo;
  beatDurations?: number[];
  voiceoverUrl?: string | null;
  whisperWords?: WhisperWord[];
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
}

const EMPTY_PREVIEW_BEATS: Beat[] = [
  {
    say: 'Typ een script of laad een voorbeeld.',
    title: 'LIVE VOORBEELD',
    lighting: 'dual_spot',
    figures: [
      { who: 'a', pose: 'explain', at: 'left', emotion: 'confident', accessory: 'yellow_scarf' },
      { who: 'b', pose: 'listen', at: 'right', emotion: 'curious', accessory: 'plain' },
    ],
  },
];

export default function VideoPreviewPlayer({
  title = 'unspoken-video',
  format,
  beats,
  tempo,
  beatDurations,
  voiceoverUrl,
  whisperWords = [],
  emptyActionLabel,
  onEmptyAction,
}: Props) {
  const safeBeats = useMemo(
    () => (Array.isArray(beats) ? beats.filter((b): b is Beat => Boolean(b && typeof b === 'object')) : []),
    [beats],
  );

  const timeline = useMemo(
    () => buildSceneTimeline(safeBeats, tempo, beatDurations),
    [safeBeats, tempo, beatDurations],
  );

  const emptyBackdropTimeline = useMemo(
    () => buildSceneTimeline(EMPTY_PREVIEW_BEATS, tempo),
    [tempo],
  );

  const isDevilScene = useMemo(() => {
    return safeBeats.some(
      (b) =>
        b.lighting === 'horror' ||
        (Array.isArray(b.figures) &&
          b.figures.some(
            (f) =>
              f.accessory === 'devil' ||
              f.pose === 'devil_scare' ||
              f.pose === 'devil_taunt' ||
              f.pose === 'devil_threat',
          )),
    );
  }, [safeBeats]);

  const [playing, setPlaying] = useState(false);
  const [frame, setFrame] = useState(0);
  const [exactSec, setExactSec] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportPct, setExportPct] = useState(0);
  const [exportError, setExportError] = useState<string | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const safeFrame = Math.max(0, Math.min(frame, Math.max(0, timeline.totalFrames - 1)));
  const frameRef = useRef(safeFrame);
  frameRef.current = safeFrame;
  const exactSecRef = useRef(0);
  exactSecRef.current = exactSec;

  useEffect(() => {
    setPlaying(false);
    setFrame(0);
    setExactSec(0);
    setExportError(null);
    if (exportAbortRef.current) {
      exportAbortRef.current.abort();
      exportAbortRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [safeBeats, format, tempo]);

  useEffect(() => {
    return () => {
      if (exportAbortRef.current) {
        exportAbortRef.current.abort();
        exportAbortRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!playing || safeBeats.length === 0) {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
      return;
    }

    let rafId = 0;
    const audioEl = audioRef.current;
    const hasAudio = Boolean(voiceoverUrl && audioEl);
    const startSec = exactSecRef.current;
    const startTs = performance.now() - startSec * 1000;

    if (hasAudio && audioEl) {
      audioEl.currentTime = Math.min(startSec, audioEl.duration || startSec);
      audioEl.play().catch(() => {});
    }

    const tick = (now: number) => {
      const nextSec =
        hasAudio && audioEl && !audioEl.paused && !audioEl.ended
          ? audioEl.currentTime
          : (now - startTs) / 1000;
      const nextFrame = Math.floor(nextSec * FPS);

      if (nextSec >= timeline.totalSeconds || nextFrame >= timeline.totalFrames - 1) {
        setFrame(0);
        setExactSec(0);
        setPlaying(false);
        if (audioEl) {
          audioEl.pause();
          audioEl.currentTime = 0;
        }
        return;
      }

      setExactSec(nextSec);
      setFrame(nextFrame);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, safeBeats.length, timeline.totalFrames, timeline.totalSeconds, voiceoverUrl]);

  const active = findBeatAtFrame(timeline, safeFrame);
  const currentSec = playing ? exactSec : safeFrame / FPS;
  const activePalette =
    active?.item.beat.motionCard?.palette ?? active?.item.beat.stylePalette;
  const isLightStage =
    active?.item.beat.motionCard?.variant === 'full_card' &&
    activePalette === 'studio_light';

  // 3–5 woorden tegelijk in beeld: gesproken woord exact synchroon geel (#F4E34A), andere woorden wit (#FFFFFF), zwarte rand
  const activeCaptionChunk = useMemo(() => {
    if (active?.item.beat.sectionCard) {
      return null;
    }
    if (whisperWords.length > 0) {
      return findActiveCaptionChunk(whisperWords, currentSec, 5);
    }

    if (!active?.item.beat.say) return null;
    const rawSay = active.item.beat.say.trim();
    const prefMatch = rawSay.match(/^\s*(?:you|me|protagonist|viewer|ik|jij|je|hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*[ab]|he|she|guy|girl|friend|other|person\s*[ab]|voice\s*[ab])\s*:\s*["“”]?(.+?)["“”]?\s*$/i);
    const spokenText = prefMatch ? prefMatch[1].trim() : rawSay;
    const beatStartSec = active.item.startFrame / FPS;
    const beatDurSec = Math.max(0.05, active.item.durationFrames / FPS);
    const fallbackWords = buildBeatFallbackWords(spokenText, beatStartSec, beatDurSec);
    return findActiveCaptionChunk(fallbackWords, currentSec, 5);
  }, [whisperWords, currentSec, active]);

  async function handleBrowserVideoExport() {
    if (safeBeats.length === 0) return;
    if (exporting && exportAbortRef.current) {
      exportAbortRef.current.abort();
      exportAbortRef.current = null;
      setExporting(false);
      setExportPct(0);
      return;
    }

    setPlaying(false);
    setExportError(null);
    setExporting(true);
    setExportPct(0);
    const ctrl = new AbortController();
    exportAbortRef.current = ctrl;
    try {
      const result = await exportCodedTimelineToVideo({
        title,
        format,
        timeline,
        whisperWords,
        voiceoverUrl,
        signal: ctrl.signal,
        onProgress: (pct) => setExportPct(pct),
      });
      triggerBlobDownload(result.blob, result.filename);
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setExportError(err instanceof Error ? err.message : 'Downloaden is mislukt.');
      }
    } finally {
      if (exportAbortRef.current === ctrl) {
        exportAbortRef.current = null;
      }
      setExporting(false);
    }
  }

  return (
    <div className="space-y-3">
      {voiceoverUrl && (
        <audio
          ref={audioRef}
          src={voiceoverUrl}
          preload="metadata"
          onEnded={() => {
            setPlaying(false);
            setFrame(0);
          }}
        />
      )}

      <div
        className={`relative mx-auto overflow-hidden rounded-2xl border ${
          isLightStage
            ? 'border-violet-200 dark:border-slate-700 bg-[#FAF9FE]'
            : 'border-slate-800 bg-[#07080c]'
        } ${
          format === '9:16' ? 'w-full max-w-[300px] aspect-[9/16]' : 'w-full aspect-video'
        }`}
      >
        {safeBeats.length > 0 ? (
          <>
            <StageScene
              format={format}
              timeline={timeline}
              frame={safeFrame}
              exactSec={currentSec}
              whisperWords={whisperWords}
              className="w-full h-full"
            />
            {activeCaptionChunk && (
              <div
                className={`pointer-events-none absolute text-center ${
                  format === '9:16' ? 'left-4 right-8 bottom-[17%]' : 'inset-x-10 bottom-4'
                }`}
              >
                <div
                  data-testid="caption-chunk"
                  className={`inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 font-extrabold tracking-wide uppercase leading-tight [paint-order:stroke_fill] ${
                    format === '9:16'
                      ? 'text-[16px] [-webkit-text-stroke:2.2px_#000000] [text-shadow:0_2px_0_#000000,0_-2px_0_#000000,2px_0_0_#000000,-2px_0_0_#000000,2px_2px_0_#000000,-2px_-2px_0_#000000,2px_-2px_0_#000000,-2px_2px_0_#000000]'
                      : 'text-[13px] sm:text-[15px] md:text-[16px] [-webkit-text-stroke:1.8px_#000000] [text-shadow:0_1.5px_0_#000000,0_-1.5px_0_#000000,1.5px_0_0_#000000,-1.5px_0_0_#000000,1.5px_1.5px_0_#000000,-1.5px_-1.5px_0_#000000,1.5px_-1.5px_0_#000000,-1.5px_1.5px_0_#000000]'
                  }`}
                >
                  {activeCaptionChunk.words.map((item, idx) => (
                    <span
                      key={`${activeCaptionChunk.chunkStartIdx + idx}-${item.word}`}
                      data-testid={item.active ? 'caption-word-active' : 'caption-word-inactive'}
                      data-active={item.active ? 'true' : 'false'}
                      className={item.active ? (isDevilScene ? 'text-[#A855F7]' : 'text-[#F4E34A]') : 'text-white'}
                    >
                      {item.word}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="relative h-full w-full">
            <StageScene
              format={format}
              timeline={emptyBackdropTimeline}
              frame={16}
              className="w-full h-full opacity-35"
            />
            <div className="absolute inset-0 flex h-full flex-col items-center justify-center gap-3 bg-[#07080c]/45 p-6 text-center text-xs text-slate-200">
              <p className="leading-relaxed text-slate-200 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
                Plak een script of klik op “Analyseer &amp; verdeel in zinnen” om direct het live voorbeeld te zien.
              </p>
              {onEmptyAction && emptyActionLabel && (
                <button
                  type="button"
                  onClick={onEmptyAction}
                  className="min-h-[38px] rounded-xl bg-[#F4E34A] px-3.5 py-2 text-xs font-semibold text-[#07080c] hover:opacity-90 transition-opacity shadow-lg"
                >
                  {emptyActionLabel}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <input
          type="range"
          min={0}
          max={Math.max(0, timeline.totalFrames - 1)}
          value={safeFrame}
          disabled={safeBeats.length === 0 || exporting}
          onChange={(e) => {
            const next = Number(e.target.value);
            setPlaying(false);
            setFrame(next);
            setExactSec(next / FPS);
            if (audioRef.current) {
              audioRef.current.pause();
              audioRef.current.currentTime = next / FPS;
            }
          }}
          aria-label="Tijdlijn voorbeeld"
          className="w-full accent-slate-900 dark:accent-[#F4E34A]"
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safeBeats.length === 0 || exporting}
              onClick={() => setPlaying((p) => !p)}
              className="min-h-[40px] rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? 'Pauze' : 'Afspelen'}
            </button>
            <button
              type="button"
              disabled={safeBeats.length === 0 || exporting}
              onClick={() => {
                setPlaying(false);
                setFrame(0);
                setExactSec(0);
                if (audioRef.current) {
                  audioRef.current.pause();
                  audioRef.current.currentTime = 0;
                }
              }}
              aria-label="Terug naar begin"
              className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-300 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {currentSec.toFixed(1)}s / {timeline.totalSeconds.toFixed(1)}s
            {active ? ` · beat ${active.item.index + 1}/${timeline.items.length}` : ''}
          </div>
        </div>

        {safeBeats.length > 0 && (
          <div className="space-y-1.5 pt-0.5">
            <button
              type="button"
              data-testid="download-coded-video-button"
              onClick={() => void handleBrowserVideoExport()}
              className={`w-full min-h-[40px] rounded-xl px-3.5 py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                exporting
                  ? 'border border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
                  : 'border border-violet-300 dark:border-violet-700 bg-violet-50/70 dark:bg-violet-950/30 text-violet-900 dark:text-violet-100 hover:bg-violet-100 dark:hover:bg-violet-900/40'
              }`}
            >
              {exporting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {exporting ? `Video opslaan… ${exportPct}% (klik om te stoppen)` : 'Download video (gratis)'}
            </button>
            {exporting && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full bg-violet-600 transition-all duration-150"
                  style={{ width: `${Math.max(4, exportPct)}%` }}
                />
              </div>
            )}
            {exportError && (
              <p className="text-[11px] text-red-600 dark:text-red-400">{exportError}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

