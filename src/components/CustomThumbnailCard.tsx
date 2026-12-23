import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  getThumbnailDimensions,
  inferThumbnailDefaults,
  renderCustomThumbnail,
  sanitizeThumbnailFilename,
  THUMBNAIL_VARIANTS,
  ThumbnailVariant,
} from '@/scene/thumbnailGenerator';
import {
  ALLOWED_POSES,
  ALLOWED_PROPS,
  BeatProp,
  POSE_LABELS,
  PoseName,
  PROP_LABELS,
  VideoFormat,
} from '@/scene/types';
import { Download, Image as ImageIcon, RotateCcw } from 'lucide-react';

interface Props {
  title: string;
  script?: string;
  format: VideoFormat;
  compact?: boolean;
}

export default function CustomThumbnailCard({
  title,
  script = '',
  format,
  compact = false,
}: Props) {
  const inferred = useMemo(() => inferThumbnailDefaults(title, script), [title, script]);

  const [customTitle, setCustomTitle] = useState<string | null>(null);
  const [variant, setVariant] = useState<ThumbnailVariant>(inferred.variant);
  const [prop, setProp] = useState<BeatProp>(inferred.prop);
  const [pose, setPose] = useState<PoseName>(inferred.pose);
  const [userTouchedStyle, setUserTouchedStyle] = useState(false);
  const [downloadedNotice, setDownloadedNotice] = useState(false);

  const titleInputId = useId();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Sync automatic visual style when switching to a different video/title until the user customizes it
  useEffect(() => {
    if (!userTouchedStyle) {
      setVariant(inferred.variant);
      setProp(inferred.prop);
      setPose(inferred.pose);
    }
  }, [inferred, userTouchedStyle]);

  const effectiveTitle = (customTitle !== null ? customTitle : title).trim() || 'Nieuwe uitlegvideo';
  const dims = useMemo(() => getThumbnailDimensions(format), [format]);
  const filename = useMemo(
    () => sanitizeThumbnailFilename(effectiveTitle, format),
    [effectiveTitle, format],
  );

  // Render crisp native-resolution artwork whenever settings change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = dims.width;
    canvas.height = dims.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = () => {
      renderCustomThumbnail(ctx, {
        title: effectiveTitle,
        format,
        variant,
        prop,
        pose,
        scriptHint: script,
      });
    };

    draw();
    // Re-draw once web fonts finish loading so the headline uses Plus Jakarta Sans
    if (document.fonts && document.fonts.ready) {
      let cancelled = false;
      document.fonts.ready.then(() => {
        if (!cancelled) draw();
      });
      return () => {
        cancelled = true;
      };
    }
    return undefined;
  }, [dims.width, dims.height, effectiveTitle, format, variant, prop, pose, script]);

  function handleDownloadPng() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setDownloadedNotice(true);
      window.setTimeout(() => setDownloadedNotice(false), 2400);
    } catch {
      /* canvas export niet beschikbaar */
    }
  }

  function handleReset() {
    setCustomTitle(null);
    setUserTouchedStyle(false);
    setVariant(inferred.variant);
    setProp(inferred.prop);
    setPose(inferred.pose);
  }

  return (
    <div className="space-y-3">
      <div className="space-y-0.5">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <ImageIcon className="h-3.5 w-3.5 text-amber-500 shrink-0" />
            Eigen thumbnail met titel
          </p>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
            {dims.width}×{dims.height} · PNG
          </span>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Los beeld in exact hetzelfde formaat als de video (hoeft niet in de video voor te komen).
        </p>
      </div>

      <div className={`grid gap-3.5 ${compact ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-12 items-start'}`}>
        {/* Preview canvas in exact native aspect ratio */}
        <div className={compact ? '' : 'md:col-span-5'}>
          <div
            className={`relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-[#07080c] shadow-sm ${
              format === '9:16'
                ? compact
                  ? 'aspect-[9/16] max-w-[200px] mx-auto'
                  : 'aspect-[9/16] max-w-[250px] mx-auto'
                : 'aspect-[16/9] w-full'
            }`}
          >
            <canvas
              ref={canvasRef}
              data-testid="custom-thumbnail-canvas"
              data-dimensions={`${dims.width}x${dims.height}`}
              aria-label={`Gegenereerde thumbnail voor ${effectiveTitle} (${dims.width}×${dims.height})`}
              className="w-full h-full block"
            />
          </div>
        </div>

        {/* Controls & download */}
        <div className={`space-y-3 ${compact ? '' : 'md:col-span-7'}`}>
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={titleInputId}
                className="text-[11px] font-semibold text-slate-700 dark:text-slate-200"
              >
                Titel op thumbnail
              </label>
              {(customTitle !== null || userTouchedStyle) && (
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1"
                >
                  <RotateCcw className="h-3 w-3" />
                  Herstel
                </button>
              )}
            </div>
            <input
              id={titleInputId}
              type="text"
              value={customTitle !== null ? customTitle : title}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Typ de titel voor op de thumbnail"
              className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-medium text-slate-900 dark:text-white"
            />
          </div>

          <div className="space-y-1">
            <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Stijl
            </span>
            <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="Thumbnail-stijl">
              {THUMBNAIL_VARIANTS.map((v) => {
                const active = variant === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setUserTouchedStyle(true);
                      setVariant(v.id);
                    }}
                    title={v.description}
                    className={`min-h-[36px] rounded-xl border px-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:border-slate-400'
                    }`}
                  >
                    {v.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Symbool
              </span>
              <select
                value={prop}
                onChange={(e) => {
                  setUserTouchedStyle(true);
                  setProp(e.target.value as BeatProp);
                }}
                className="w-full min-h-[36px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs text-slate-900 dark:text-white"
              >
                {ALLOWED_PROPS.map((p) => (
                  <option key={p} value={p}>
                    {PROP_LABELS[p]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Pose
              </span>
              <select
                value={pose}
                onChange={(e) => {
                  setUserTouchedStyle(true);
                  setPose(e.target.value as PoseName);
                }}
                className="w-full min-h-[36px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs text-slate-900 dark:text-white"
              >
                {ALLOWED_POSES.map((p) => (
                  <option key={p} value={p}>
                    {POSE_LABELS[p]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <button
            type="button"
            onClick={handleDownloadPng}
            className="w-full min-h-[42px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 text-xs font-semibold px-4 py-2 inline-flex items-center justify-center gap-2 transition-opacity"
          >
            <Download className="h-4 w-4 shrink-0" />
            {downloadedNotice
              ? 'Thumbnail gedownload!'
              : `Download thumbnail (${dims.width}×${dims.height} PNG)`}
          </button>
        </div>
      </div>
    </div>
  );
}
