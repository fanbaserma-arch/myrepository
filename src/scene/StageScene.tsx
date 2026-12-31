import { useEffect, useRef, useState } from 'react';
import { onUnspokenSceneImageLoaded, renderStageToCanvas } from './canvasRenderer';
import { STAGE_BG_COLOR } from './stageLayout';
import { SceneTimeline } from './timeline';
import { VideoFormat, WhisperWord } from './types';

interface StageSceneProps {
  format: VideoFormat;
  timeline: SceneTimeline;
  frame: number;
  exactSec?: number;
  whisperWords?: WhisperWord[];
  className?: string;
  fastRender?: boolean;
}

/**
 * Renders the live stage preview using the single-source-of-truth canvas renderer
 * so every lighting preset, spotlight, dust mote, scenic prop (door/stairs/bench),
 * icon, pose, camera zoom, and impact shake matches the exported video exactly.
 */
export default function StageScene({ format, timeline, frame, exactSec, whisperWords, className }: StageSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);
  const width = format === '9:16' ? 1080 : 1920;
  const height = format === '9:16' ? 1920 : 1080;

  useEffect(() => {
    let cancelled = false;

    const paint = () => {
      if (cancelled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        setRenderError('Canvas 2D wordt niet ondersteund in deze browser.');
        return;
      }
      try {
        renderStageToCanvas(ctx, format, timeline, frame, { exactSec, whisperWords });
        setRenderError((prev) => (prev === null ? prev : null));
      } catch (err) {
        console.error('StageScene render error:', err);
        setRenderError(err instanceof Error ? err.message : 'Voorbeeld kon niet worden getekend.');
      }
    };

    paint();

    const unsubscribeImg = onUnspokenSceneImageLoaded(() => {
      if (!cancelled) paint();
    });

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) paint();
      }).catch(() => {});
    }

    return () => {
      cancelled = true;
      unsubscribeImg();
    };
  }, [format, timeline, frame, exactSec, whisperWords, width, height]);

  return (
    <div className={`relative ${className ?? ''}`}>
      <canvas
        id="render-stage"
        ref={canvasRef}
        width={width}
        height={height}
        aria-label="Live voorbeeld van de scène"
        className="w-full h-full"
        style={{ display: 'block', backgroundColor: STAGE_BG_COLOR }}
      />
      {renderError && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#07080c]/95 p-4 text-center text-xs text-amber-200">
          Voorbeeld fout: {renderError}
        </div>
      )}
    </div>
  );
}
