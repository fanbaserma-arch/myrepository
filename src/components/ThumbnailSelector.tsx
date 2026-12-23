import { useEffect, useMemo, useState } from 'react';
import { renderStageToCanvas } from '@/scene/canvasRenderer';
import { buildSceneTimeline } from '@/scene/timeline';
import { Beat, VideoFormat, VideoTempo } from '@/scene/types';
import { Check, Sparkles } from 'lucide-react';

export interface ThumbnailCandidate {
  slot: 'hook' | 'peak' | 'climax';
  label: string;
  frame: number;
  timeSec: number;
  score: number;
  yellowPct: number;
  contrast: number;
  dataUrl: string;
}

interface Props {
  beats: Beat[];
  format: VideoFormat;
  tempo: VideoTempo;
  selectedSlot?: 'hook' | 'peak' | 'climax' | null;
  onSelect?: (candidate: ThumbnailCandidate) => void;
}

const PROP_PRIORITY: Record<string, number> = {
  exclamation: 5,
  question: 4,
  lightbulb: 4,
  eye: 3,
  heart: 3,
  shield: 3,
  clock: 2,
  steps: 2,
  speech: 1,
};

function scoreCanvasFrame(canvas: HTMLCanvasElement): { score: number; yellowPct: number; contrast: number } {
  const probe = document.createElement('canvas');
  probe.width = 90;
  probe.height = 160;
  const pCtx = probe.getContext('2d');
  if (!pCtx) return { score: 0, yellowPct: 0, contrast: 0 };
  pCtx.drawImage(canvas, 0, 0, probe.width, probe.height);
  const { data } = pCtx.getImageData(0, 0, probe.width, probe.height);
  const n = data.length / 4;
  let sumLum = 0;
  let sumLumSq = 0;
  let yellowCount = 0;
  let brightCount = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    sumLum += lum;
    sumLumSq += lum * lum;
    if (lum > 180) brightCount += 1;
    if (r > 190 && g > 180 && b < 130) yellowCount += 1;
  }
  const mean = sumLum / n;
  const variance = Math.max(0, sumLumSq / n - mean * mean);
  const contrast = Math.sqrt(variance);
  const yellowRatio = yellowCount / n;
  const brightRatio = brightCount / n;
  const score = Math.min(100, contrast * 0.9 + yellowRatio * 950 + brightRatio * 220);
  return {
    score: Math.round(score * 10) / 10,
    yellowPct: Math.round(yellowRatio * 1000) / 10,
    contrast: Math.round(contrast * 10) / 10,
  };
}

export default function ThumbnailSelector({ beats, format, tempo, selectedSlot, onSelect }: Props) {
  const [candidates, setCandidates] = useState<ThumbnailCandidate[]>([]);
  const [activeSlot, setActiveSlot] = useState<'hook' | 'peak' | 'climax' | null>(selectedSlot ?? null);

  const signature = useMemo(() => JSON.stringify({ beats, format, tempo }), [beats, format, tempo]);

  useEffect(() => {
    if (!beats || beats.length === 0) {
      setCandidates([]);
      return;
    }
    const timeline = buildSceneTimeline(beats, tempo);
    const dims = format === '9:16' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };
    const hookFrame = Math.min(timeline.totalFrames - 1, Math.max(0, Math.round(Math.min(0.45, timeline.totalSeconds * 0.08) * timeline.fps)));

    let peakItem = timeline.items[Math.floor(timeline.items.length / 2)] ?? timeline.items[0];
    let bestPrio = -1;
    for (const item of timeline.items) {
      const propScore = PROP_PRIORITY[item.beat.prop ?? 'none'] ?? 0;
      const prio = propScore + (item.beat.title ? 1 : 0);
      if (prio > bestPrio && item.index > 0 && item.index < Math.max(1, timeline.items.length - 1)) {
        bestPrio = prio;
        peakItem = item;
      }
    }
    const peakFrame = Math.min(timeline.totalFrames - 1, peakItem.startFrame + Math.round(peakItem.durationFrames * 0.45));
    const climaxFrame = Math.min(timeline.totalFrames - 1, Math.max(0, Math.round(timeline.totalFrames * 0.78)));

    const slots: Array<{ slot: 'hook' | 'peak' | 'climax'; label: string; frame: number }> = [
      { slot: 'hook', label: 'Opening Hook', frame: hookFrame },
      { slot: 'peak', label: 'Symbool-piek', frame: peakFrame },
      { slot: 'climax', label: 'Climax', frame: climaxFrame },
    ];

    const offscreen = document.createElement('canvas');
    offscreen.width = dims.width;
    offscreen.height = dims.height;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;

    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = format === '9:16' ? 216 : 320;
    previewCanvas.height = format === '9:16' ? 384 : 180;
    const prCtx = previewCanvas.getContext('2d');
    if (!prCtx) return;

    const built: ThumbnailCandidate[] = slots.map((s) => {
      renderStageToCanvas(ctx, format, timeline, s.frame);
      const metrics = scoreCanvasFrame(offscreen);
      prCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
      prCtx.drawImage(offscreen, 0, 0, previewCanvas.width, previewCanvas.height);
      return {
        slot: s.slot,
        label: s.label,
        frame: s.frame,
        timeSec: Math.round((s.frame / timeline.fps) * 10) / 10,
        score: metrics.score,
        yellowPct: metrics.yellowPct,
        contrast: metrics.contrast,
        dataUrl: previewCanvas.toDataURL('image/jpeg', 0.82),
      };
    });

    setCandidates(built);
    const best = [...built].sort((a, b) => b.score - a.score)[0];
    if (best && !selectedSlot) {
      setActiveSlot(best.slot);
      onSelect?.(best);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  if (candidates.length === 0) return null;

  const bestSlot = [...candidates].sort((a, b) => b.score - a.score)[0]?.slot;
  const chosenSlot = activeSlot ?? bestSlot;

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-amber-500" />
          Automatische Thumbnail-keuze
        </p>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          Gescoord op contrast &amp; geel accent
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        {candidates.map((c) => {
          const isSelected = c.slot === chosenSlot;
          const isBest = c.slot === bestSlot;
          return (
            <button
              key={c.slot}
              type="button"
              onClick={() => {
                setActiveSlot(c.slot);
                onSelect?.(c);
              }}
              className={`group text-left rounded-xl border overflow-hidden transition-all ${
                isSelected
                  ? 'border-slate-900 dark:border-[#F4E34A] ring-2 ring-slate-900/15 dark:ring-[#F4E34A]/30'
                  : 'border-slate-200 dark:border-slate-700 hover:border-slate-400'
              }`}
            >
              <div className="relative bg-[#07080c]">
                <img
                  src={c.dataUrl}
                  alt={c.label}
                  className={`w-full object-cover ${format === '9:16' ? 'aspect-[9/16]' : 'aspect-[16/9]'}`}
                />
                {isSelected && (
                  <span className="absolute top-1.5 right-1.5 h-5 w-5 rounded-full bg-[#F4E34A] text-[#07080c] flex items-center justify-center">
                    <Check className="h-3 w-3 stroke-[3]" />
                  </span>
                )}
                {isBest && (
                  <span className="absolute bottom-1.5 left-1.5 rounded bg-[#F4E34A] px-1.5 py-0.5 text-[10px] font-bold text-[#07080c]">
                    Beste
                  </span>
                )}
              </div>
              <div className="p-2 bg-white dark:bg-slate-900">
                <p className="text-[11px] font-semibold text-slate-900 dark:text-white truncate">{c.label}</p>
                <p className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {c.timeSec}s · score {c.score}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
