import { useEffect, useMemo, useRef, useState } from 'react';
import StageScene from '@/scene/StageScene';
import { buildSceneTimeline, findBeatAtFrame, FPS } from '@/scene/timeline';
import { Beat, VideoFormat, VideoTempo, WhisperWord } from '@/scene/types';
import { Pause, Play, RotateCcw } from 'lucide-react';

interface Props {
  format: VideoFormat;
  beats: Beat[];
  tempo: VideoTempo;
  beatDurations?: number[];
  voiceoverUrl?: string | null;
  whisperWords?: WhisperWord[];
}

export default function VideoPreviewPlayer({
  format,
  beats,
  tempo,
  beatDurations,
  voiceoverUrl,
  whisperWords = [],
}: Props) {
  const timeline = useMemo(
    () => buildSceneTimeline(beats, tempo, beatDurations),
    [beats, tempo, beatDurations],
  );

  const [playing, setPlaying] = useState(false);
  const [frame, setFrame] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const frameRef = useRef(frame);
  frameRef.current = frame;

  useEffect(() => {
    setPlaying(false);
    setFrame(0);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [beats, format, tempo]);

  useEffect(() => {
    if (!playing) {
      if (audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
      return;
    }

    let rafId = 0;
    const audioEl = audioRef.current;
    const hasAudio = Boolean(voiceoverUrl && audioEl);
    const startTs = performance.now() - (frameRef.current / FPS) * 1000;

    if (hasAudio && audioEl) {
      audioEl.currentTime = Math.min(frameRef.current / FPS, audioEl.duration || frameRef.current / FPS);
      audioEl.play().catch(() => {});
    }

    const tick = (now: number) => {
      let nextFrame: number;
      if (hasAudio && audioEl && !audioEl.paused && !audioEl.ended) {
        nextFrame = Math.floor(audioEl.currentTime * FPS);
      } else {
        nextFrame = Math.floor(((now - startTs) / 1000) * FPS);
      }

      if (nextFrame >= timeline.totalFrames - 1) {
        setFrame(0);
        setPlaying(false);
        if (audioEl) {
          audioEl.pause();
          audioEl.currentTime = 0;
        }
        return;
      }

      setFrame(nextFrame);
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [playing, timeline.totalFrames, voiceoverUrl]);

  const active = findBeatAtFrame(timeline, frame);
  const currentSec = frame / FPS;

  // Gebruik echte Whisper-tijden indien beschikbaar, anders geschatte 3-woord-groepen binnen de beat
  const activeSubtitleChunk = useMemo(() => {
    if (whisperWords.length > 0) {
      let idx = whisperWords.findIndex((w, i) => {
        const nextStart = i + 1 < whisperWords.length ? whisperWords[i + 1].start : w.end + 0.25;
        return currentSec >= w.start && currentSec < Math.max(w.end + 0.05, nextStart);
      });
      if (idx === -1) {
        const last = whisperWords[whisperWords.length - 1];
        if (currentSec >= last.start && currentSec <= last.end + 0.3) {
          idx = whisperWords.length - 1;
        }
      }
      if (idx !== -1) {
        const groupStart = Math.floor(idx / 3) * 3;
        return whisperWords.slice(groupStart, groupStart + 3).map((w, j) => ({
          word: w.word,
          isActive: groupStart + j === idx,
        }));
      }
      return [];
    }

    if (!active?.item.beat.say) return [];
    const words = active.item.beat.say.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const ratio = Math.min(0.999, Math.max(0, active.localFrame / Math.max(1, active.item.durationFrames)));
    const activeIdx = Math.min(words.length - 1, Math.floor(ratio * words.length));
    const groupStart = Math.floor(activeIdx / 3) * 3;
    return words.slice(groupStart, groupStart + 3).map((word, j) => ({
      word,
      isActive: groupStart + j === activeIdx,
    }));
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
          format === '9:16' ? 'max-w-[300px] aspect-[9/16]' : 'w-full aspect-video'
        }`}
      >
        {beats.length > 0 ? (
          <>
            <StageScene format={format} timeline={timeline} frame={frame} className="w-full h-full" />
            {activeSubtitleChunk.length > 0 && (
              <div
                className={`pointer-events-none absolute inset-x-3 text-center ${
                  format === '9:16' ? 'bottom-[25.5%]' : 'bottom-4'
                }`}
              >
                <span className="inline-block rounded px-2 py-0.5 text-[13px] font-extrabold tracking-wide drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
                  {activeSubtitleChunk.map((w, idx) => (
                    <span key={idx} className={w.isActive ? 'text-[#F4E34A]' : 'text-white'}>
                      {w.word}{' '}
                    </span>
                  ))}
                </span>
              </div>
            )}
          </>
        ) : (
          <div className="flex h-full items-center justify-center p-6 text-center text-xs text-slate-400">
            Voeg zinnen toe of klik op “Verdeel in zinnen” om het voorbeeld te zien.
          </div>
        )}
      </div>

      <div className="space-y-2">
        <input
          type="range"
          min={0}
          max={Math.max(0, timeline.totalFrames - 1)}
          value={frame}
          disabled={beats.length === 0}
          onChange={(e) => {
            const next = Number(e.target.value);
            setPlaying(false);
            setFrame(next);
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
              disabled={beats.length === 0}
              onClick={() => setPlaying((p) => !p)}
              className="min-h-[40px] rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
            >
              {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {playing ? 'Pauze' : 'Afspelen'}
            </button>
            <button
              type="button"
              disabled={beats.length === 0}
              onClick={() => {
                setPlaying(false);
                setFrame(0);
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
