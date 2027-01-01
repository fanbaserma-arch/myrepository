import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  getThumbnailDimensions,
  inferThumbnailDefaults,
  renderCustomThumbnail,
  sanitizeThumbnailFilename,
  shortenThumbnailTitle,
  THUMBNAIL_ACCENTS,
  THUMBNAIL_VARIANTS,
  ThumbnailArrowDirection,
  ThumbnailGroupTone,
  ThumbnailSide,
  ThumbnailVariant,
} from '@/scene/thumbnailGenerator';
import {
  ALLOWED_EMOTIONS,
  ALLOWED_POSES,
  ALLOWED_PROPS,
  BeatEmotion,
  BeatProp,
  EMOTION_LABELS,
  FigureGender,
  POSE_LABELS,
  PoseName,
  PROP_LABELS,
  VideoFormat,
} from '@/scene/types';
import { Download, Heart, Image as ImageIcon, Play, RotateCcw, Shuffle, ThumbsUp, UserPlus } from 'lucide-react';

interface Props {
  title: string;
  script?: string;
  format: VideoFormat;
  compact?: boolean;
  defaultGender?: FigureGender;
  defaultSecondGender?: FigureGender;
  onCanvasChange?: (canvas: HTMLCanvasElement | null) => void;
}

export default function CustomThumbnailCard({
  title,
  script = '',
  format,
  compact = false,
  defaultGender,
  defaultSecondGender,
  onCanvasChange,
}: Props) {
  const shortenedTitle = useMemo(() => shortenThumbnailTitle(title), [title]);
  const inferred = useMemo(() => inferThumbnailDefaults(title, script), [title, script]);

  const [customTitle, setCustomTitle] = useState<string | null>(null);
  const [variant, setVariant] = useState<ThumbnailVariant>(inferred.variant);
  const [prop, setProp] = useState<BeatProp>(inferred.prop);
  const [pose, setPose] = useState<PoseName>(inferred.pose);
  const [emotion, setEmotion] = useState<BeatEmotion>(inferred.emotion);
  const [gender, setGender] = useState<FigureGender>(defaultGender ?? inferred.gender);
  const [primarySide, setPrimarySide] = useState<ThumbnailSide>('left');
  const [showSecondPerson, setShowSecondPerson] = useState<boolean>(inferred.showSecondPerson);
  const [secondGender, setSecondGender] = useState<FigureGender>(defaultSecondGender ?? inferred.secondGender);
  const [secondPose, setSecondPose] = useState<PoseName>(inferred.secondPose);
  const [secondEmotion, setSecondEmotion] = useState<BeatEmotion>(inferred.secondEmotion);
  const [secondSide, setSecondSide] = useState<ThumbnailSide>('right');
  const [arrowDirection, setArrowDirection] = useState<ThumbnailArrowDirection>('auto');
  const [accentColor, setAccentColor] = useState<string>('#F4E34A');
  const [characterScale, setCharacterScale] = useState<number>(1);
  const [secondCharacterScale, setSecondCharacterScale] = useState<number>(1);
  const [groupTone, setGroupTone] = useState<ThumbnailGroupTone>('none');
  const [userTouchedStyle, setUserTouchedStyle] = useState(false);
  const [downloadedNotice, setDownloadedNotice] = useState(false);

  const titleInputId = useId();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    onCanvasChange?.(canvasRef.current);
    return () => {
      onCanvasChange?.(null);
    };
  }, [onCanvasChange]);

  useEffect(() => {
    if (defaultGender) setGender(defaultGender);
  }, [defaultGender]);

  useEffect(() => {
    if (defaultSecondGender) setSecondGender(defaultSecondGender);
  }, [defaultSecondGender]);

  // Sync automatic visual style when switching to a different video/title until the user customizes it
  useEffect(() => {
    if (!userTouchedStyle) {
      setVariant(inferred.variant);
      setProp(inferred.prop);
      setPose(inferred.pose);
      setEmotion(inferred.emotion);
      setGender(defaultGender ?? inferred.gender);
      setShowSecondPerson(inferred.showSecondPerson);
      setSecondGender(defaultSecondGender ?? inferred.secondGender);
      setSecondPose(inferred.secondPose);
      setSecondEmotion(inferred.secondEmotion);
    }
  }, [inferred, userTouchedStyle, defaultGender, defaultSecondGender]);

  const effectiveTitle = (customTitle !== null ? customTitle : shortenedTitle || title).trim() || 'Nieuwe uitlegvideo';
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
        emotion,
        gender,
        primarySide,
        showSecondPerson,
        secondGender,
        secondPose,
        secondEmotion,
        secondSide,
        arrowDirection,
        accentColor,
        scriptHint: script,
        characterScale,
        secondCharacterScale,
        groupTone,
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
  }, [dims.width, dims.height, effectiveTitle, format, variant, prop, pose, emotion, gender, primarySide, showSecondPerson, secondGender, secondPose, secondEmotion, secondSide, arrowDirection, accentColor, script, characterScale, secondCharacterScale, groupTone]);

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
    setEmotion(inferred.emotion);
    setGender(inferred.gender);
    setPrimarySide('left');
    setShowSecondPerson(inferred.showSecondPerson);
    setSecondGender(inferred.secondGender);
    setSecondPose(inferred.secondPose);
    setSecondEmotion(inferred.secondEmotion);
    setSecondSide('right');
    setArrowDirection('auto');
    setAccentColor('#F4E34A');
    setCharacterScale(1);
    setSecondCharacterScale(1);
    setGroupTone('none');
  }

  function handleRandomCombo() {
    setUserTouchedStyle(true);
    const v = THUMBNAIL_VARIANTS[Math.floor(Math.random() * THUMBNAIL_VARIANTS.length)];
    const nonEmptyProps = ALLOWED_PROPS.filter((p) => p !== 'none');
    const p = nonEmptyProps[Math.floor(Math.random() * nonEmptyProps.length)];
    const po = ALLOWED_POSES[Math.floor(Math.random() * ALLOWED_POSES.length)];
    const em = ALLOWED_EMOTIONS[Math.floor(Math.random() * ALLOWED_EMOTIONS.length)];
    const ac = THUMBNAIL_ACCENTS[Math.floor(Math.random() * THUMBNAIL_ACCENTS.length)];
    const two = v.id === 'duel' || v.id === 'split_vs' || Math.random() < 0.45;
    setVariant(v.id);
    setProp(p);
    setPose(po);
    setEmotion(em);
    setShowSecondPerson(two);
    if (two) {
      setGender('boy');
      setSecondGender('girl');
    }
    setAccentColor(ac.hex);
  }

  function applyGirlHugsBoyPreset() {
    setUserTouchedStyle(true);
    setVariant('halo');
    setShowSecondPerson(true);
    setGender('boy');
    setPose('hug');
    setEmotion('happy');
    setSecondGender('girl');
    setSecondPose('hug');
    setSecondEmotion('in_love');
    setProp('heart');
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
          Automatisch ingekort voor leesbaarheid (los van de volledige YouTube-titel).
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
                Korte tekst op thumbnail
              </label>
              {(customTitle !== null ||
                userTouchedStyle ||
                characterScale !== 1 ||
                secondCharacterScale !== 1 ||
                primarySide !== 'left' ||
                secondSide !== 'right' ||
                arrowDirection !== 'auto') && (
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
              value={customTitle !== null ? customTitle : shortenedTitle || title}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Typ de korte titel voor op de thumbnail"
              className="w-full min-h-[38px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-medium text-slate-900 dark:text-white"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Stijl ({THUMBNAIL_VARIANTS.length})
              </span>
              <button
                type="button"
                onClick={handleRandomCombo}
                className="text-[11px] font-semibold text-slate-600 dark:text-[#F4E34A] hover:underline inline-flex items-center gap-1"
              >
                <Shuffle className="h-3 w-3" />
                Verrassend ontwerp
              </button>
            </div>
            <div
              className={`grid gap-1.5 ${compact ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-5'}`}
              role="group"
              aria-label="Thumbnail-stijl"
            >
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
                    className={`min-h-[34px] rounded-xl border px-1.5 text-[11px] font-semibold transition-colors truncate ${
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

          <div className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-800/40 p-2.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={showSecondPerson}
                  data-testid="toggle-second-person"
                  onClick={() => {
                    setUserTouchedStyle(true);
                    const next = !showSecondPerson;
                    setShowSecondPerson(next);
                    if (next && gender === 'neutral') setGender('boy');
                    if (next && secondGender === 'neutral') setSecondGender('girl');
                  }}
                  className={`min-h-[34px] rounded-xl border px-2.5 text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                    showSecondPerson
                      ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                      : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-400'
                  }`}
                >
                  <UserPlus className="h-3.5 w-3.5 shrink-0" />
                  {showSecondPerson ? '2 personen (actief)' : '+ 2e persoon invoegen'}
                </button>

                <button
                  type="button"
                  data-testid="preset-girl-hug-boy"
                  onClick={applyGirlHugsBoyPreset}
                  className="min-h-[34px] rounded-xl border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-900 dark:text-amber-200 px-2.5 text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                >
                  <Heart className="h-3 w-3 shrink-0" />
                  Meisje knuffelt jongen
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  <span>Geel:</span>
                  <select
                    aria-label="Geslacht hoofdpersoon"
                    value={gender}
                    onChange={(e) => {
                      setUserTouchedStyle(true);
                      setGender(e.target.value as FigureGender);
                    }}
                    className="min-h-[30px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px] text-slate-900 dark:text-white"
                  >
                    <option value="boy">Jongen</option>
                    <option value="girl">Meisje</option>
                    <option value="neutral">Neutraal</option>
                  </select>
                </label>

                <div
                  className="inline-flex items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5"
                  role="group"
                  aria-label="Positie gele hoofdpersoon"
                >
                  {(['left', 'right'] as const).map((side) => {
                    const active = primarySide === side;
                    return (
                      <button
                        key={side}
                        type="button"
                        data-testid={`primary-side-${side}`}
                        aria-pressed={active}
                        onClick={() => setPrimarySide(side)}
                        className={`min-h-[26px] rounded-md px-2 text-[11px] font-semibold transition-colors ${
                          active
                            ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {side === 'left' ? 'Links' : 'Rechts'}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {showSecondPerson && (
              <div
                className={`grid gap-2 pt-1 border-t border-slate-200 dark:border-slate-700/70 ${
                  compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                }`}
              >
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    2e persoon (wit)
                  </span>
                  <select
                    aria-label="Geslacht tweede persoon"
                    value={secondGender}
                    onChange={(e) => {
                      setUserTouchedStyle(true);
                      setSecondGender(e.target.value as FigureGender);
                    }}
                    className="w-full min-h-[34px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="girl">Meisje</option>
                    <option value="boy">Jongen</option>
                    <option value="neutral">Neutraal</option>
                  </select>
                </label>

                <div className="space-y-1">
                  <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Positie 2e persoon (wit)
                  </span>
                  <div
                    className="grid grid-cols-2 gap-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 min-h-[34px]"
                    role="group"
                    aria-label="Positie witte bijpersoon"
                  >
                    {(['left', 'right'] as const).map((side) => {
                      const active = secondSide === side;
                      return (
                        <button
                          key={side}
                          type="button"
                          data-testid={`second-side-${side}`}
                          aria-pressed={active}
                          onClick={() => setSecondSide(side)}
                          className={`rounded-lg px-2 text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          {side === 'left' ? 'Links' : 'Rechts'}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Pose 2e persoon
                  </span>
                  <select
                    aria-label="Pose tweede persoon"
                    value={secondPose}
                    onChange={(e) => {
                      setUserTouchedStyle(true);
                      setSecondPose(e.target.value as PoseName);
                    }}
                    className="w-full min-h-[34px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs text-slate-900 dark:text-white"
                  >
                    {ALLOWED_POSES.map((p) => (
                      <option key={p} value={p}>
                        {POSE_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    Emotie 2e persoon
                  </span>
                  <select
                    aria-label="Emotie tweede persoon"
                    value={secondEmotion}
                    onChange={(e) => {
                      setUserTouchedStyle(true);
                      setSecondEmotion(e.target.value as BeatEmotion);
                    }}
                    className="w-full min-h-[34px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs text-slate-900 dark:text-white"
                  >
                    {ALLOWED_EMOTIONS.map((em) => (
                      <option key={em} value={em}>
                        {EMOTION_LABELS[em]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <div className={`grid gap-2.5 pt-1 border-t border-slate-200 dark:border-slate-700/70 ${showSecondPerson && !compact ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <label className="block space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  <span>Grootte karakter</span>
                  <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {Math.round(characterScale * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="Grootte hoofdpersoon"
                  min={0.6}
                  max={1.6}
                  step={0.05}
                  value={characterScale}
                  onChange={(e) => setCharacterScale(Number(e.target.value))}
                  className="w-full accent-slate-900 dark:accent-[#F4E34A]"
                />
              </label>

              {showSecondPerson && (
                <label className="block space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                    <span>Grootte 2e persoon</span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {Math.round(secondCharacterScale * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Grootte tweede persoon"
                    min={0.6}
                    max={1.6}
                    step={0.05}
                    value={secondCharacterScale}
                    onChange={(e) => setSecondCharacterScale(Number(e.target.value))}
                    className="w-full accent-slate-900 dark:accent-[#F4E34A]"
                  />
                </label>
              )}
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-700/70 space-y-1">
              <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Groep invoegen (bystanders)
              </span>
              <div className="grid grid-cols-3 gap-1" role="group" aria-label="Groep op thumbnail">
                {[
                  { id: 'none', label: 'Geen' },
                  { id: 'yellow', label: 'Geel (we)' },
                  { id: 'white', label: 'Wit (they)' },
                ].map((g) => {
                  const active = groupTone === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setUserTouchedStyle(true);
                        setGroupTone(g.id as ThumbnailGroupTone);
                      }}
                      className={`min-h-[30px] rounded-lg border px-1 text-[11px] font-semibold transition-colors truncate ${
                        active
                          ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {g.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Symbool ({ALLOWED_PROPS.length - 1})
              </span>
              <select
                aria-label="Thumbnail symbool"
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
                Pose ({ALLOWED_POSES.length})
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

            <div className="col-span-2 grid grid-cols-3 gap-1.5" role="group" aria-label="Snelle iconen thumbnail">
              {(
                [
                  { id: 'like', label: 'Like', icon: <ThumbsUp className="h-3 w-3 shrink-0" /> },
                  { id: 'subscribe', label: 'Subscribe', icon: <Play className="h-3 w-3 shrink-0" /> },
                  { id: 'heart', label: 'Hart', icon: <Heart className="h-3 w-3 shrink-0" /> },
                ] as const
              ).map((item) => {
                const active = prop === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setUserTouchedStyle(true);
                      setProp(item.id);
                    }}
                    className={`min-h-[30px] rounded-lg border px-2 text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap ${
                      active
                        ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-400'
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                );
              })}
            </div>

            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Emotie
              </span>
              <select
                value={emotion}
                onChange={(e) => {
                  setUserTouchedStyle(true);
                  setEmotion(e.target.value as BeatEmotion);
                }}
                className="w-full min-h-[36px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs text-slate-900 dark:text-white"
              >
                {ALLOWED_EMOTIONS.map((em) => (
                  <option key={em} value={em}>
                    {EMOTION_LABELS[em]}
                  </option>
                ))}
              </select>
            </label>

            <div className="space-y-1">
              <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Accentkleur
              </span>
              <div className="flex items-center gap-1.5 min-h-[36px]">
                {THUMBNAIL_ACCENTS.map((ac) => {
                  const selected = accentColor.toLowerCase() === ac.hex.toLowerCase();
                  return (
                    <button
                      key={ac.hex}
                      type="button"
                      title={ac.label}
                      aria-label={ac.label}
                      aria-pressed={selected}
                      onClick={() => {
                        setUserTouchedStyle(true);
                        setAccentColor(ac.hex);
                      }}
                      className={`h-7 w-7 rounded-full border-2 transition-transform ${
                        selected ? 'scale-110 border-slate-900 dark:border-white' : 'border-slate-300 dark:border-slate-600 hover:scale-105'
                      }`}
                      style={{ backgroundColor: ac.hex }}
                    />
                  );
                })}
              </div>
            </div>

            <div className="col-span-2 space-y-1">
              <span className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Pijlrichting
              </span>
              <div
                className="grid grid-cols-2 sm:grid-cols-4 gap-1.5"
                role="group"
                aria-label="Richting van de pijl"
              >
                {(
                  [
                    { id: 'auto', label: 'Automatisch' },
                    { id: 'left_to_right', label: 'Naar rechts →' },
                    { id: 'right_to_left', label: '← Naar links' },
                    { id: 'none', label: 'Geen pijl' },
                  ] as const
                ).map((opt) => {
                  const active = arrowDirection === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`arrow-dir-${opt.id}`}
                      aria-pressed={active}
                      onClick={() => setArrowDirection(opt.id)}
                      className={`min-h-[32px] rounded-xl border px-2 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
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
