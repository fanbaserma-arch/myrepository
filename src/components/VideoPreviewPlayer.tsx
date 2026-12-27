import { useEffect, useMemo, useRef, useState } from 'react';
import StageScene from '@/scene/StageScene';
import { buildSceneTimeline, findBeatAtFrame, FPS } from '@/scene/timeline';
import { Beat, VideoFormat, VideoTempo, WhisperWord } from '@/scene/types';
import { isKeyCaptionWord } from '@/scene/unspokenStandard';
import { Pause, Play, RotateCcw } from 'lucide-react';

interface Props {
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

  const [playing, setPlaying] = useState(false);
  const [frame, setFrame] = useState(0);
  const [exactSec, setExactSec] = useState(0);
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
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [safeBeats, format, tempo]);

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

  // Woord-voor-woord captions gesynchroniseerd met Whisper (met sleutelwoorden in geel, binnen Shorts safe area)
  const activeSubtitleWord = useMemo(() => {
    const normalizeToken = (raw: string) =>
      raw
        .toLowerCase()
        .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    const beatFocusWords = new Set(
      (active?.item.beat.captionFocus ?? '')
        .split(/\s+/)
        .map(normalizeToken)
        .filter(Boolean),
    );
    const isFocusWord = (w: string) =>
      isKeyCaptionWord(w) || beatFocusWords.has(normalizeToken(w));

    if (whisperWords.length > 0) {
      // Exact millisecond handoff matching edge-tts WordBoundary (no artificial delay or stale hold)
      let idx = whisperWords.findIndex((w, i) => {
        const nextStart = i + 1 < whisperWords.length ? whisperWords[i + 1].start : w.end + 0.12;
        const switchEnd = nextStart <= w.end + 0.18 ? nextStart : Math.min(nextStart, w.end + 0.08);
        return currentSec >= w.start && currentSec < switchEnd;
      });
      if (idx === -1) {
        const last = whisperWords[whisperWords.length - 1];
        if (currentSec >= last.start && currentSec <= last.end + 0.14) {
          idx = whisperWords.length - 1;
        }
      }
      if (idx !== -1) {
        const word = whisperWords[idx].word;
        return { word, isKey: isFocusWord(word) };
      }
      return null;
    }

    if (!active?.item.beat.say) return null;
    const rawSay = active.item.beat.say.trim();
    const prefMatch = rawSay.match(/^\s*(?:you|me|protagonist|viewer|ik|jij|je|hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*[ab]|he|she|guy|girl|friend|other|person\s*[ab]|voice\s*[ab])\s*:\s*["“”]?(.+?)["“”]?\s*$/i);
    const spokenText = prefMatch ? prefMatch[1].trim() : rawSay;
    const words = spokenText.split(/\s+/).filter(Boolean);
    if (words.length === 0) return null;
    const localSec = Math.max(0, currentSec - active.item.startFrame / FPS);
    const beatDurSec = Math.max(0.05, active.item.durationFrames / FPS);
    const ratio = Math.min(0.999, localSec / beatDurSec);
    const activeIdx = Math.min(words.length - 1, Math.floor(ratio * words.length));
    const word = words[activeIdx];
    return { word, isKey: isFocusWord(word) };
  }, [whisperWords, currentSec, active]);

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
        className={`relative mx-auto overflow-hidden rounded-2xl border border-slate-800 bg-[#07080c] ${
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
            {activeSubtitleWord && (
              <div
                className={`pointer-events-none absolute text-center ${
                  format === '9:16' ? 'left-7 right-10 bottom-[28.5%]' : 'inset-x-6 bottom-5'
                }`}
              >
                <span
                  data-testid="caption-word"
                  className={`inline-block px-1 py-0.5 font-extrabold tracking-wide uppercase text-[#F4E34A] [paint-order:stroke_fill] [-webkit-text-stroke:2.5px_#000000] [text-shadow:0_2px_0_#000000,0_-2px_0_#000000,2px_0_0_#000000,-2px_0_0_#000000,2px_2px_0_#000000,-2px_-2px_0_#000000,2px_-2px_0_#000000,-2px_2px_0_#000000] ${
                    format === '9:16' ? 'text-[19px]' : 'text-[17px]'
                  }`}
                >
                  {activeSubtitleWord.word}
                </span>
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
          disabled={safeBeats.length === 0}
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

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safeBeats.length === 0}
              onClick={() => setPlaying((p) => !p)}
              className="min-h-[40px] rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? 'Pauze' : 'Afspelen'}
            </button>
            <button
              type="button"
              disabled={safeBeats.length === 0}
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
      </div>
    </div>
  );
}
