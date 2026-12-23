import { useEffect, useRef, useState } from 'react';
import { renderStageToCanvas } from '@/scene/canvasRenderer';
import { buildSceneTimeline, SceneTimeline } from '@/scene/timeline';
import { Beat, VideoFormat, VideoTempo } from '@/scene/types';

interface RenderInitPayload {
  format: VideoFormat;
  beats: Beat[];
  tempo: VideoTempo;
  beatDurations?: number[];
}

interface RenderChunkParams {
  startFrame: number;
  endFrame: number;
  step?: number;
  postPath?: string;
}

declare global {
  interface Window {
    __initScene?: (payload: RenderInitPayload) => { totalFrames: number; width: number; height: number };
    __setFrame?: (frame: number) => void;
    __renderChunk?: (params: RenderChunkParams) => Promise<{ writtenFrames: number }>;
  }
}

export default function RenderStage() {
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 1080, h: 1920 });
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<{
    format: VideoFormat;
    timeline: SceneTimeline;
  }>({
    format: '9:16',
    timeline: buildSceneTimeline([], 'normaal'),
  });

  useEffect(() => {
    function paint(frame: number) {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const { format, timeline } = stateRef.current;
      renderStageToCanvas(ctx, format, timeline, frame);
    }

    window.__initScene = (next: RenderInitPayload) => {
      const fmt: VideoFormat = next.format === '16:9' ? '16:9' : '9:16';
      const w = fmt === '16:9' ? 1920 : 1080;
      const h = fmt === '16:9' ? 1080 : 1920;
      const timeline = buildSceneTimeline(next.beats, next.tempo, next.beatDurations);
      stateRef.current = { format: fmt, timeline };
      setSize({ w, h });
      if (canvasRef.current) {
        canvasRef.current.width = w;
        canvasRef.current.height = h;
      }
      paint(0);
      return {
        totalFrames: timeline.totalFrames,
        width: w,
        height: h,
      };
    };

    window.__setFrame = (nextFrame: number) => {
      paint(nextFrame);
    };

    window.__renderChunk = async ({ startFrame, endFrame, step = 2, postPath = '/frame' }: RenderChunkParams) => {
      const canvas = canvasRef.current;
      if (!canvas) throw new Error('Render canvas ontbreekt.');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D-context ontbreekt.');
      const { format, timeline } = stateRef.current;
      const safeStep = Math.max(1, Math.floor(step));

      const toJpegBlob = () =>
        new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (blob) => {
              if (blob) resolve(blob);
              else reject(new Error('Canvas naar JPEG exporteren mislukt.'));
            },
            'image/jpeg',
            0.92,
          );
        });

      let writtenFrames = 0;
      for (let f = startFrame; f < endFrame; f += safeStep) {
        renderStageToCanvas(ctx, format, timeline, f);
        const blob = await toJpegBlob();
        const repeat = Math.min(safeStep, endFrame - f);
        const res = await fetch(`${postPath}?repeat=${repeat}`, {
          method: 'POST',
          headers: { 'Content-Type': 'image/jpeg' },
          body: blob,
        });
        if (!res.ok) {
          throw new Error(`Frame-upload mislukt (${res.status}): ${await res.text()}`);
        }
        writtenFrames += repeat;
      }
      return { writtenFrames };
    };

    return () => {
      delete window.__initScene;
      delete window.__setFrame;
      delete window.__renderChunk;
    };
  }, []);

  return (
    <div style={{ width: size.w, height: size.h, margin: 0, padding: 0, overflow: 'hidden', background: '#07080c' }}>
      <canvas
        id="render-stage"
        ref={canvasRef}
        width={size.w}
        height={size.h}
        style={{ display: 'block', width: size.w, height: size.h }}
      />
    </div>
  );
}
