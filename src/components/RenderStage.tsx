import { useEffect, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import StageScene from '@/scene/StageScene';
import { buildSceneTimeline } from '@/scene/timeline';
import { Beat, VideoFormat, VideoTempo } from '@/scene/types';

interface RenderInitPayload {
  format: VideoFormat;
  beats: Beat[];
  tempo: VideoTempo;
  beatDurations?: number[];
}

declare global {
  interface Window {
    __initScene?: (payload: RenderInitPayload) => { totalFrames: number; width: number; height: number };
    __setFrame?: (frame: number) => void;
  }
}

export default function RenderStage() {
  const [payload, setPayload] = useState<RenderInitPayload>({
    format: '9:16',
    beats: [],
    tempo: 'normaal',
  });
  const [frame, setFrame] = useState(0);

  const timeline = useMemo(
    () => buildSceneTimeline(payload.beats, payload.tempo, payload.beatDurations),
    [payload.beats, payload.tempo, payload.beatDurations],
  );

  useEffect(() => {
    window.__initScene = (next: RenderInitPayload) => {
      const nextTimeline = buildSceneTimeline(next.beats, next.tempo, next.beatDurations);
      flushSync(() => {
        setPayload(next);
        setFrame(0);
      });
      return {
        totalFrames: nextTimeline.totalFrames,
        width: next.format === '16:9' ? 1920 : 1080,
        height: next.format === '16:9' ? 1080 : 1920,
      };
    };

    window.__setFrame = (nextFrame: number) => {
      flushSync(() => {
        setFrame(nextFrame);
      });
    };

    return () => {
      delete window.__initScene;
      delete window.__setFrame;
    };
  }, []);

  const w = payload.format === '16:9' ? 1920 : 1080;
  const h = payload.format === '16:9' ? 1080 : 1920;

  return (
    <div style={{ width: w, height: h, margin: 0, padding: 0, overflow: 'hidden', background: '#07080c' }}>
      <StageScene format={payload.format} timeline={timeline} frame={frame} />
    </div>
  );
}
