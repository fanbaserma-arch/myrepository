import { buildBeatFallbackWords, findActiveCaptionChunk } from './captionChunks';
import { renderStageToCanvas } from './canvasRenderer';
import { drawSubtitleChunkToContext } from './hyperMotion';
import { findBeatAtFrame, FPS, SceneTimeline } from './timeline';
import { VideoFormat, WhisperWord } from './types';

export interface CodedVideoExportOptions {
  title: string;
  format: VideoFormat;
  timeline: SceneTimeline;
  whisperWords?: WhisperWord[];
  voiceoverUrl?: string | null;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}

export interface CodedVideoExportResult {
  blob: Blob;
  mimeType: string;
  filename: string;
  durationSeconds: number;
  frameCount: number;
}

export function pickSupportedVideoMimeType(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'video/webm';
  }
  const candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}

export function extensionForMimeType(mimeType: string): 'mp4' | 'webm' {
  return String(mimeType || '').toLowerCase().includes('mp4') ? 'mp4' : 'webm';
}

export function buildCodedExportFilename(title: string, mimeType: string): string {
  const slug = String(title || 'unspoken-video')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  const ext = extensionForMimeType(mimeType);
  return `${slug || 'unspoken-video'}.${ext}`;
}

function scheduleSubtleSfx(
  audioCtx: AudioContext,
  dest: MediaStreamAudioDestinationNode,
  whenSec: number,
  kind: 'beat' | 'click',
): void {
  try {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    const t = Math.max(audioCtx.currentTime + 0.01, whenSec);
    if (kind === 'click') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(780, t);
      osc.frequency.exponentialRampToValueAtTime(320, t + 0.06);
      gain.gain.setValueAtTime(0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.07);
    } else {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(190, t);
      osc.frequency.exponentialRampToValueAtTime(95, t + 0.14);
      gain.gain.setValueAtTime(0.035, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.16);
    }
  } catch {
    /* negeer WebAudio-fout */
  }
}

export async function exportCodedTimelineToVideo(
  opts: CodedVideoExportOptions,
): Promise<CodedVideoExportResult> {
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Video-export wordt alleen ondersteund in een moderne browser.');
  }
  const { timeline, format, whisperWords = [] } = opts;
  const totalFrames = Math.max(1, timeline.totalFrames);
  const canvas = document.createElement('canvas');
  canvas.width = format === '9:16' ? 720 : 1280;
  canvas.height = format === '9:16' ? 1280 : 720;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Kon geen 2D-canvas aanmaken voor video-export.');
  }

  const mimeType = pickSupportedVideoMimeType();
  const videoStream = canvas.captureStream(FPS);
  const tracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

  let audioCtx: AudioContext | null = null;
  let audioEl: HTMLAudioElement | null = null;
  if (typeof AudioContext !== 'undefined') {
    try {
      try {
        audioCtx = new AudioContext({ sampleRate: 48000 });
      } catch {
        audioCtx = new AudioContext();
      }
      const dest = audioCtx.createMediaStreamDestination();
      if (opts.voiceoverUrl) {
        audioEl = new Audio(opts.voiceoverUrl);
        audioEl.crossOrigin = 'anonymous';
        const src = audioCtx.createMediaElementSource(audioEl);
        src.connect(dest);
      } else {
        // Subtle transition ticks & cursor click audio cues for silent coded export
        const base = audioCtx.currentTime + 0.05;
        for (const item of timeline.items) {
          const itemStartSec = item.startFrame / FPS;
          if (item.index > 0) {
            scheduleSubtleSfx(audioCtx, dest, base + itemStartSec, 'beat');
          }
          if (item.beat.motionCard?.kind === 'ui_action') {
            const clickOffset = (item.durationFrames / FPS) * 0.52;
            scheduleSubtleSfx(audioCtx, dest, base + itemStartSec + clickOffset, 'click');
          }
        }
      }
      tracks.push(...dest.stream.getAudioTracks());
    } catch {
      /* ga door met video-only stream */
    }
  }

  const combinedStream = new MediaStream(tracks);
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: format === '9:16' ? 4_500_000 : 5_500_000,
  });

  const drawFrameAt = (frame: number) => {
    // Stage renderer operates cleanly in native 1080x1920 / 1920x1080 virtual coordinates scaled to canvas
    const virtualW = format === '9:16' ? 1080 : 1920;
    const virtualH = format === '9:16' ? 1920 : 1080;
    const sx = canvas.width / virtualW;
    const sy = canvas.height / virtualH;
    const sec = frame / FPS;
    const active = findBeatAtFrame(timeline, frame);

    ctx.save();
    ctx.setTransform(sx, 0, 0, sy, 0, 0);
    renderStageToCanvas(ctx, format, timeline, frame, {
      exactSec: sec,
      whisperWords,
    });

    if (active && !active.item.beat.sectionCard) {
      let chunk = whisperWords.length > 0 ? findActiveCaptionChunk(whisperWords, sec, 5) : null;
      if (!chunk && active.item.beat.say) {
        const rawSay = active.item.beat.say.trim();
        const prefMatch = rawSay.match(/^\s*(?:you|me|protagonist|viewer|ik|jij|je|hij|zij|ze|man|vrouw|vriend|vriendin|ander|persoon\s*[ab]|he|she|guy|girl|friend|other|person\s*[ab]|voice\s*[ab])\s*:\s*["“”]?(.+?)["“”]?\s*$/i);
        const spokenText = prefMatch ? prefMatch[1].trim() : rawSay;
        const beatStartSec = active.item.startFrame / FPS;
        const beatDurSec = Math.max(0.05, active.item.durationFrames / FPS);
        const fallbackWords = buildBeatFallbackWords(spokenText, beatStartSec, beatDurSec);
        chunk = findActiveCaptionChunk(fallbackWords, sec, 5);
      }
      if (chunk) {
        const isDevilScene = timeline.items.some(
          (it) =>
            it.beat.lighting === 'horror' ||
            it.beat.figures.some(
              (f) =>
                f.accessory === 'devil' ||
                f.pose === 'devil_scare' ||
                f.pose === 'devil_taunt' ||
                f.pose === 'devil_threat',
            ),
        );
        drawSubtitleChunkToContext(ctx, chunk.words, virtualW, virtualH, format === '9:16', isDevilScene);
      }
    }
    ctx.restore();
  };

  drawFrameAt(0);

  return new Promise<CodedVideoExportResult>((resolve, reject) => {
    let rafId = 0;
    let settled = false;

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      for (const tr of combinedStream.getTracks()) {
        try {
          tr.stop();
        } catch {
          /* negeer */
        }
      }
      if (audioEl) {
        try {
          audioEl.pause();
        } catch {
          /* negeer */
        }
      }
      if (audioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
    };

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    recorder.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Browser video-opname mislukt tijdens renderen.'));
    };

    recorder.onstop = () => {
      if (settled) return;
      settled = true;
      cleanup();
      const blob = new Blob(chunks, { type: mimeType });
      opts.onProgress?.(100);
      resolve({
        blob,
        mimeType,
        filename: buildCodedExportFilename(opts.title, mimeType),
        durationSeconds: timeline.totalSeconds,
        frameCount: totalFrames,
      });
    };

    if (opts.signal) {
      opts.signal.addEventListener(
        'abort',
        () => {
          if (settled) return;
          settled = true;
          try {
            recorder.stop();
          } catch {
            /* negeer */
          }
          cleanup();
          reject(new Error('Video-export geannuleerd.'));
        },
        { once: true },
      );
    }

    recorder.start(200);
    if (audioEl) {
      audioEl.play().catch(() => {});
    }

    const startTs = performance.now();
    const frameIntervalMs = 1000 / FPS;
    let lastRenderedFrame = -1;

    const pump = () => {
      if (settled) return;
      const elapsedSec = (performance.now() - startTs) / 1000;
      const frame = Math.min(totalFrames - 1, Math.floor(elapsedSec * FPS));
      if (frame !== lastRenderedFrame) {
        drawFrameAt(frame);
        lastRenderedFrame = frame;
        opts.onProgress?.(Math.min(99, Math.round(((frame + 1) / totalFrames) * 100)));
      }
      if (elapsedSec >= timeline.totalSeconds) {
        drawFrameAt(totalFrames - 1);
        setTimeout(() => {
          if (!settled && recorder.state !== 'inactive') {
            recorder.stop();
          }
        }, Math.ceil(frameIntervalMs * 2));
        return;
      }
      rafId = requestAnimationFrame(pump);
    };

    rafId = requestAnimationFrame(pump);
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}
