import { useState } from 'react';
import {
  generateHpcStoryboardPackage,
  HpcStoryboardPackage,
  MAX_16_9_SECONDS,
  MAX_SHORT_SECONDS,
  MIN_SHORT_SECONDS,
} from '@/scene/hpcDirector';
import { VideoFormat, VideoTempo } from '@/scene/types';
import { Check, CheckCircle2, Clapperboard, Copy, RefreshCw, Sparkles } from 'lucide-react';

interface Props {
  initialTopic?: string;
  initialFormat?: VideoFormat;
  initialTempo?: VideoTempo;
  activePackage: HpcStoryboardPackage | null;
  onApplyPackage: (pkg: HpcStoryboardPackage) => void;
}

const SHORT_PRESETS = [
  { label: '30s Short', seconds: 30 },
  { label: '40s Short', seconds: 40 },
  { label: '55s Short', seconds: 55 },
];

const LONG_PRESETS = [
  { label: '1 min', seconds: 60 },
  { label: '3 min', seconds: 180 },
  { label: '5 min', seconds: 300 },
  { label: '8 min (max)', seconds: 480 },
];

export default function HpcDirectorPanel({
  initialTopic = '',
  initialFormat = '9:16',
  initialTempo = 'normaal',
  activePackage,
  onApplyPackage,
}: Props) {
  const [topic, setTopic] = useState<string>(initialTopic);
  const [format, setFormat] = useState<VideoFormat>(initialFormat);
  const [targetSeconds, setTargetSeconds] = useState<number>(initialFormat === '16:9' ? 180 : 38);
  const [language, setLanguage] = useState<'nl' | 'en'>('nl');
  const [variantSeed, setVariantSeed] = useState<number>(0);
  const [copiedMarkdown, setCopiedMarkdown] = useState<boolean>(false);

  const minSec = format === '9:16' ? MIN_SHORT_SECONDS : 45;
  const maxSec = format === '9:16' ? MAX_SHORT_SECONDS : MAX_16_9_SECONDS;

  function handleFormatSwitch(nextFormat: VideoFormat) {
    setFormat(nextFormat);
    const nextTarget = nextFormat === '16:9' ? 180 : 38;
    setTargetSeconds(nextTarget);
    if (activePackage) {
      const pkg = generateHpcStoryboardPackage({
        topic: topic.trim() || activePackage.topic,
        format: nextFormat,
        targetSeconds: nextTarget,
        language,
        tempo: initialTempo,
        variantSeed,
      });
      onApplyPackage(pkg);
    }
  }

  function handleGenerate(nextSeed = variantSeed) {
    const clampedSec = Math.min(maxSec, Math.max(minSec, Math.round(Number(targetSeconds) || minSec)));
    const pkg = generateHpcStoryboardPackage({
      topic: topic.trim() || 'Waarom stille zelfcontrole altijd wint',
      format,
      targetSeconds: clampedSec,
      language,
      tempo: initialTempo,
      variantSeed: nextSeed,
    });
    onApplyPackage(pkg);
  }

  async function handleCopyMarkdown() {
    if (!activePackage) return;
    try {
      await navigator.clipboard.writeText(activePackage.markdownOutput);
      setCopiedMarkdown(true);
      window.setTimeout(() => setCopiedMarkdown(false), 2200);
    } catch {
      setCopiedMarkdown(false);
    }
  }

  return (
    <section
      aria-label="HPC Scriptschrijver en Visuele Regisseur"
      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Clapperboard className="h-4 w-4 text-slate-700 dark:text-[#F4E34A]" />
            HPC Scriptschrijver &amp; Visuele Regisseur
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            High-retention Hook → Progression → Climax storyboard in Zwart/Wit/Goud voor 9:16 Shorts en 16:9 video’s (tot 8 min).
          </p>
        </div>

        {activePackage && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = variantSeed + 1;
                setVariantSeed(next);
                handleGenerate(next);
              }}
              className="min-h-[36px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Andere invalshoek
            </button>
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="min-h-[36px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {copiedMarkdown ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedMarkdown ? 'Markdown gekopieerd' : 'Kopieer als Markdown'}
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <label className="block space-y-1.5 md:col-span-2">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">Onderwerp of kernidee</span>
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Bijv. How to approach a girl, of Waarom discipline altijd wint van motivatie"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-[#F4E34A]"
          />
        </label>

        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">Formaat</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleFormatSwitch('9:16')}
              aria-pressed={format === '9:16'}
              className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                format === '9:16'
                  ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              9:16 Short
            </button>
            <button
              type="button"
              onClick={() => handleFormatSwitch('16:9')}
              aria-pressed={format === '16:9'}
              className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                format === '16:9'
                  ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              16:9 Video (max 8 min)
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">Taal</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setLanguage('nl')}
              aria-pressed={language === 'nl'}
              className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                language === 'nl'
                  ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              Nederlands
            </button>
            <button
              type="button"
              onClick={() => setLanguage('en')}
              aria-pressed={language === 'en'}
              className={`min-h-[40px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                language === 'en'
                  ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                  : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              English
            </button>
          </div>
        </div>

        <div className="md:col-span-2 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Doellengte ({format === '9:16' ? '20–60s' : '45s–8 min / 480s'})
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(format === '9:16' ? SHORT_PRESETS : LONG_PRESETS).map((preset) => (
                <button
                  key={preset.seconds}
                  type="button"
                  onClick={() => setTargetSeconds(preset.seconds)}
                  className={`min-h-[30px] rounded-lg border px-2.5 text-[11px] font-semibold transition-colors ${
                    targetSeconds === preset.seconds
                      ? 'border-slate-900 dark:border-[#F4E34A] bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
              <input
                type="number"
                min={minSec}
                max={maxSec}
                value={Number.isFinite(targetSeconds) ? targetSeconds : minSec}
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setTargetSeconds(Number.isFinite(next) && next > 0 ? next : minSec);
                }}
                aria-label="Doellengte in seconden"
                className="w-20 min-h-[30px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs font-mono tabular-nums text-slate-900 dark:text-white"
              />
              <span className="text-xs text-slate-500 dark:text-slate-400">s</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleGenerate(variantSeed)}
            className="w-full min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 py-2 text-sm font-semibold inline-flex items-center justify-center gap-2"
          >
            <Sparkles className="h-4 w-4" />
            Genereer HPC-script &amp; storyboard (in editor laden)
          </button>
        </div>
      </div>

      {activePackage && (
        <div className="space-y-4 pt-3 border-t border-slate-200 dark:border-slate-800">
          {/* 1. Metadata */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-2.5">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              1. Metadata
            </h4>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Formaat</dt>
                <dd className="font-semibold font-mono text-slate-900 dark:text-white">
                  {activePackage.metadata.formaat}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500 dark:text-slate-400">Doellengte</dt>
                <dd className="font-semibold font-mono text-slate-900 dark:text-white">
                  {activePackage.metadata.doellengte}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-slate-500 dark:text-slate-400">Kernvraag (Hook-belofte)</dt>
                <dd className="font-semibold text-slate-900 dark:text-white">
                  {activePackage.metadata.kernvraag}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-slate-500 dark:text-slate-400">Titel (nieuwsgierigheid + uitgestelde pay-off)</dt>
                <dd className="font-semibold text-slate-900 dark:text-white">{activePackage.metadata.titel}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-slate-500 dark:text-slate-400">Thumbnail-frame (1 frame om in de video te verwerken)</dt>
                <dd className="font-medium text-slate-800 dark:text-slate-200">{activePackage.metadata.thumbnailFrame}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-slate-500 dark:text-slate-400">Categorie &amp; Gerelateerde Video-suggestie</dt>
                <dd className="font-medium text-slate-900 dark:text-white">
                  {activePackage.metadata.categorieEnSuggestie}
                </dd>
              </div>
            </dl>
          </div>

          {/* 2. Script & Animatie-storyboard (4-koloms tabel) */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              2. Script &amp; Animatie-storyboard
            </h4>
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Tijd / Fase</th>
                    <th className="py-2.5 px-3 font-semibold min-w-[180px]">Voice-over (exacte tekst)</th>
                    <th className="py-2.5 px-3 font-semibold min-w-[220px]">
                      Stick-figure Animatie &amp; Visuele Actie (Zwart/Wit/Goud)
                    </th>
                    <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Gouden Caption Focus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {activePackage.rows.map((row) => (
                    <tr
                      key={row.index}
                      className="bg-white dark:bg-slate-900 align-top hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${
                            row.phase === 'H'
                              ? 'bg-[#F4E34A] text-[#07080c]'
                              : row.phase === 'C'
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-100'
                          }`}
                        >
                          {row.timePhase}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-900 dark:text-slate-100 leading-relaxed">
                        {row.voiceover}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300 leading-relaxed">
                        {row.visualAction}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="inline-block rounded-md bg-[#07080c] px-2 py-1 text-[11px] font-extrabold uppercase tracking-wide text-[#F4E34A]">
                          {row.captionFocus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* 3. Retentie-check (Zelfcontrole) */}
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/60 dark:bg-emerald-950/30 p-4 space-y-2">
            <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5" />
              3. Retentie-check (Zelfcontrole)
            </h4>
            <ul className="list-disc pl-4 space-y-1.5 text-xs text-emerald-900/90 dark:text-emerald-100/90">
              <li>
                <strong>Clou niet te vroeg weggegeven:</strong> {activePackage.algorithmCheck.clouCheck}
              </li>
              <li>
                <strong>Geen saaie pauzes in het script:</strong> {activePackage.algorithmCheck.pacingCheck}
              </li>
              <li>
                <strong>Information Gain:</strong> {activePackage.algorithmCheck.informationGain}
              </li>
              <li>
                <strong>Swap Test:</strong> {activePackage.algorithmCheck.swapTest}
              </li>
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
