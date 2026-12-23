import { useEffect, useMemo, useState } from 'react';
import { renderStageToCanvas } from '@/scene/canvasRenderer';
import { buildSceneTimeline } from '@/scene/timeline';
import { Beat, VideoFormat, VideoTempo } from '@/scene/types';
import { Check, Sparkles } from 'lucide-react';

export interface ThumbnailCandidate {
  id: string;
  slot: 'hook' | 'peak' | 'climax' | 'beat';
  beatIndex: number;
  label: string;
  frame: number;
  timeSec: number;
  score: number;
  yellowPct: number;
  contrast: number;
  hasProp: boolean;
  hasTitle: boolean;
  reason: string;
  dataUrl: string;
}

interface Props {
  beats: Beat[];
  format: VideoFormat;
  tempo: VideoTempo;
  beatDurations?: number[] | null;
  mode?: 'top3' | 'all_beats';
  selectedBeatIndex?: number | null;
  onSelect?: (candidate: ThumbnailCandidate) => void;
  onCandidatesReady?: (candidates: ThumbnailCandidate[]) => void;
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

function buildReason(hasProp: boolean, hasTitle: boolean, yellowPct: number, contrast: number): string {
  const parts: string[] = [];
  if (hasProp) parts.push('duidelijk geel symbool');
  if (hasTitle) parts.push('krachtige hook-titel');
  parts.push(`${yellowPct}% geel accent`);
  parts.push(`contrast ${contrast}`);
  return parts.join(' · ');
}

export default function ThumbnailSelector({
  beats,
  format,
  tempo,
  beatDurations,
  mode = 'top3',
  selectedBeatIndex,
  onSelect,
  onCandidatesReady,
}: Props) {
  const [candidates, setCandidates] = useState<ThumbnailCandidate[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const signature = useMemo(
    () => JSON.stringify({ beats, format, tempo, beatDurations, mode }),
    [beats, format, tempo, beatDurations, mode],
  );

  useEffect(() => {
    if (!beats || beats.length === 0) {
      setCandidates([]);
      return;
    }
    const timeline = buildSceneTimeline(beats, tempo, beatDurations);
    const dims = format === '9:16' ? { width: 1080, height: 1920 } : { width: 1920, height: 1080 };

    let slotSpecs: Array<{
      id: string;
      slot: 'hook' | 'peak' | 'climax' | 'beat';
      beatIndex: number;
      label: string;
      frame: number;
      hasProp: boolean;
      hasTitle: boolean;
    }>;

    if (mode === 'all_beats') {
      slotSpecs = timeline.items.map((item) => ({
        id: `beat_${item.index}`,
        slot: 'beat',
        beatIndex: item.index,
        label: `Shot ${item.index + 1}${item.beat.title ? ` · ${item.beat.title}` : ''}`,
        frame: Math.min(timeline.totalFrames - 1, item.startFrame + Math.round(item.durationFrames * 0.48)),
        hasProp: Boolean(item.beat.prop && item.beat.prop !== 'none'),
        hasTitle: Boolean(item.beat.title?.trim()),
      }));
    } else {
      const hookItem = timeline.items[0];
      const hookFrame = Math.min(
        timeline.totalFrames - 1,
        Math.max(0, Math.round(Math.min(0.45, timeline.totalSeconds * 0.08) * timeline.fps)),
      );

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
      const peakFrame = Math.min(
        timeline.totalFrames - 1,
        peakItem.startFrame + Math.round(peakItem.durationFrames * 0.45),
      );
      const climaxItem = timeline.items[Math.max(0, timeline.items.length - 2)] ?? timeline.items[timeline.items.length - 1];
      const climaxFrame = Math.min(
        timeline.totalFrames - 1,
        Math.max(0, Math.round(timeline.totalFrames * 0.78)),
      );

      slotSpecs = [
        {
          id: 'hook',
          slot: 'hook',
          beatIndex: hookItem?.index ?? 0,
          label: 'Opening Hook',
          frame: hookFrame,
          hasProp: Boolean(hookItem?.beat.prop && hookItem.beat.prop !== 'none'),
          hasTitle: Boolean(hookItem?.beat.title?.trim()),
        },
        {
          id: 'peak',
          slot: 'peak',
          beatIndex: peakItem.index,
          label: 'Symbool-piek',
          frame: peakFrame,
          hasProp: Boolean(peakItem.beat.prop && peakItem.beat.prop !== 'none'),
          hasTitle: Boolean(peakItem.beat.title?.trim()),
        },
        {
          id: 'climax',
          slot: 'climax',
          beatIndex: climaxItem.index,
          label: 'Climax',
          frame: climaxFrame,
          hasProp: Boolean(climaxItem.beat.prop && climaxItem.beat.prop !== 'none'),
          hasTitle: Boolean(climaxItem.beat.title?.trim()),
        },
      ];
    }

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

    const built: ThumbnailCandidate[] = slotSpecs.map((s) => {
      renderStageToCanvas(ctx, format, timeline, s.frame);
      const metrics = scoreCanvasFrame(offscreen);
      prCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
      prCtx.drawImage(offscreen, 0, 0, previewCanvas.width, previewCanvas.height);
      return {
        id: s.id,
        slot: s.slot,
        beatIndex: s.beatIndex,
        label: s.label,
        frame: s.frame,
        timeSec: Math.round((s.frame / timeline.fps) * 10) / 10,
        score: metrics.score,
        yellowPct: metrics.yellowPct,
        contrast: metrics.contrast,
        hasProp: s.hasProp,
        hasTitle: s.hasTitle,
        reason: buildReason(s.hasProp, s.hasTitle, metrics.yellowPct, metrics.contrast),
        dataUrl: previewCanvas.toDataURL('image/jpeg', 0.8),
      };
    });

    setCandidates(built);
    onCandidatesReady?.(built);
    const ranked = [...built].sort((a, b) => b.score - a.score);
    const matched =
      selectedBeatIndex != null
        ? built.find((c) => c.beatIndex === selectedBeatIndex)
        : undefined;
    const initial = matched ?? ranked[0];
    if (initial) {
      setActiveId(initial.id);
      if (!matched) onSelect?.(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  if (candidates.length === 0) return null;

  const ranked = [...candidates].sort((a, b) => b.score - a.score);
  const best = ranked[0];
  const runnerUp = ranked[1];
  const chosenId = activeId ?? best.id;
  const chosen = candidates.find((c) => c.id === chosenId) ?? best;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-amber-500" />
          {mode === 'all_beats'
            ? `Kies thumbnail uit alle ${candidates.length} shots`
            : 'Automatische Thumbnail-keuze'}
        </p>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          Gescoord op contrast &amp; geel accent
        </span>
      </div>

      <div
        className={`grid gap-2.5 ${
          mode === 'all_beats'
            ? 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
            : 'grid-cols-3'
        }`}
      >
        {candidates.map((c) => {
          const isSelected = c.id === chosenId;
          const isBest = c.id === best.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setActiveId(c.id);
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
                    Aanbevolen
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

      {mode === 'all_beats' && chosen && (
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3 text-xs space-y-1">
          <p className="font-semibold text-slate-900 dark:text-white">
            Waarom {best.id === chosen.id ? 'het systeem deze shot aanraadt' : 'jij nu een alternatief bekijkt'}:
          </p>
          <p className="text-slate-600 dark:text-slate-300">
            <strong>{chosen.label}</strong> (score {chosen.score}): {chosen.reason}.
          </p>
          {runnerUp && best.id !== runnerUp.id && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {best.id === chosen.id
                ? `Versloeg ${runnerUp.label} (score ${runnerUp.score}: ${runnerUp.reason}).`
                : `Aanbevolen was ${best.label} (score ${best.score}: ${best.reason}).`}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
