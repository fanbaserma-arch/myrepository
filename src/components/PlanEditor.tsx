import { useMemo, useState } from 'react';
import { Settings, Job, PlanScene, VideoPlan, parsePlan, sbRequest, truncate } from '@/lib/api';
import { Loader2, Check, RefreshCw, Plus, Trash2, Combine, Wand2 } from 'lucide-react';

interface Props {
  settings: Settings;
  job: Job;
  onDone: () => void;
}

function normalizePlan(plan: VideoPlan): VideoPlan {
  return {
    title: typeof plan.title === 'string' ? plan.title : '',
    improved_prompt: typeof plan.improved_prompt === 'string' ? plan.improved_prompt : '',
    scenes: Array.isArray(plan.scenes)
      ? plan.scenes.map((s, i) => ({
          n: typeof s?.n === 'number' ? s.n : i + 1,
          seconds: typeof s?.seconds === 'number' ? s.seconds : 4,
          prompt: typeof s?.prompt === 'string' ? s.prompt : '',
          camera: typeof s?.camera === 'string' ? s.camera : '',
          characters: Array.isArray(s?.characters) ? s.characters.filter((c): c is string => typeof c === 'string') : [],
        }))
      : [],
  };
}

export default function PlanEditor({ settings, job, onDone }: Props) {
  const [plan, setPlan] = useState<VideoPlan | null>(() => {
    const p = parsePlan(job.plan);
    return p ? normalizePlan(p) : null;
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const target = useMemo(() => {
    const p = job.params && typeof job.params === 'object' ? (job.params as { seconds?: number }).seconds : null;
    return typeof p === 'number' ? p : null;
  }, [job.params]);

  const total = useMemo(
    () => (plan ? plan.scenes.reduce((sum, s) => sum + (Number.isFinite(s.seconds) ? s.seconds : 0), 0) : 0),
    [plan],
  );
  const diff = target === null ? null : total - target;

  function updateScene(idx: number, patch: Partial<PlanScene>) {
    if (!plan) return;
    setPlan({ ...plan, scenes: plan.scenes.map((s, i) => (i === idx ? { ...s, ...patch } : s)) });
  }

  function addScene() {
    if (!plan) return;
    setPlan({
      ...plan,
      scenes: [...plan.scenes, { n: plan.scenes.length + 1, seconds: 4, prompt: '', camera: '', characters: [] }],
    });
  }

  function removeScene(idx: number) {
    if (!plan) return;
    setPlan({ ...plan, scenes: plan.scenes.filter((_, i) => i !== idx).map((s, i) => ({ ...s, n: i + 1 })) });
  }

  function mergeScene(idx: number) {
    if (!plan || idx === 0) return;
    setPlan({
      ...plan,
      scenes: plan.scenes
        .map((s, i) =>
          i === idx - 1
            ? {
                ...s,
                seconds: s.seconds + plan.scenes[idx].seconds,
                prompt: [s.prompt, plan.scenes[idx].prompt].filter(Boolean).join(' '),
                camera: [s.camera, plan.scenes[idx].camera].filter(Boolean).join(', '),
                characters: Array.from(new Set([...s.characters, ...plan.scenes[idx].characters])),
              }
            : s,
        )
        .filter((_, i) => i !== idx)
        .map((s, i) => ({ ...s, n: i + 1 })),
    });
  }

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const res = await sbRequest<unknown>(settings, `jobs?id=eq.${job.id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
    setBusy(false);
    if (res.ok) {
      onDone();
    } else if (res.status === 401 || res.status === 403) {
      setError('Controleer je key.');
    } else {
      setError(res.message);
    }
  }

  if (!plan) return null;

  return (
    <div className="mt-3 rounded-lg border border-cyan-200 dark:border-cyan-900 bg-cyan-50/50 dark:bg-cyan-950/30 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
          <Wand2 className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
          Plan: {truncate(plan.title || '(geen titel)', 60)}
        </h4>
        <div className="text-xs text-slate-600 dark:text-slate-300">
          Totaal: {total}s{target !== null && ` van ${target}s`}
          {diff !== null && diff !== 0 && (
            <span className={`ml-1 font-medium ${diff > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-red-700 dark:text-red-300'}`}>
              ({diff > 0 ? `${diff}s te veel` : `${-diff}s te weinig`})
            </span>
          )}
          {diff === 0 && <span className="ml-1 text-emerald-700 dark:text-emerald-300">(klopt)</span>}
        </div>
      </div>

      {plan.improved_prompt && (
        <p className="text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap break-words">
          {plan.improved_prompt}
        </p>
      )}

      <ul className="space-y-2">
        {plan.scenes.map((s, idx) => (
          <li key={idx} className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 space-y-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Scène {idx + 1}</span>
              <label className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                sec
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={Number.isFinite(s.seconds) ? s.seconds : ''}
                  onChange={(e) => updateScene(idx, { seconds: e.target.value === '' ? NaN : Number(e.target.value) })}
                  className="w-16 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-1.5 py-0.5 text-xs"
                />
              </label>
              <div className="ml-auto flex items-center gap-1">
                {idx > 0 && (
                  <button
                    onClick={() => mergeScene(idx)}
                    title="Samenvoegen met vorige scène"
                    className="rounded p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <Combine className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  onClick={() => removeScene(idx)}
                  title="Scène verwijderen"
                  className="rounded p-1 text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <textarea
              value={s.prompt}
              onChange={(e) => updateScene(idx, { prompt: e.target.value })}
              rows={2}
              placeholder="Wat gebeurt er in deze scène?"
              className="w-full rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-2 py-1 text-xs"
            />
            <input
              type="text"
              value={s.camera}
              onChange={(e) => updateScene(idx, { camera: e.target.value })}
              placeholder="Camerabeweging (bijv. langzame dolly vooruit)"
              className="w-full rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-2 py-1 text-xs"
            />
            {s.characters.length > 0 && (
              <p className="text-xs text-slate-500 dark:text-slate-400">Personages: {s.characters.join(', ')}</p>
            )}
          </li>
        ))}
      </ul>

      <button
        onClick={addScene}
        className="inline-flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400 hover:underline"
      >
        <Plus className="h-4 w-4" />
        Scène toevoegen
      </button>

      {error && <p className="text-sm text-red-700 dark:text-red-300">{error}</p>}

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => patch({ plan, status: 'queued' })}
          disabled={busy || (diff !== null && diff !== 0)}
          title={diff !== null && diff !== 0 ? 'Maak eerst het totaal aantal seconden gelijk aan de gevraagde lengte' : undefined}
          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Goedkeuren en genereren
        </button>
        <button
          onClick={() => patch({ status: 'plan_requested', plan: null })}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw className="h-4 w-4" />
          Nieuw plan
        </button>
      </div>
      {diff !== null && diff !== 0 && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          De som van de scènelengtes moet gelijk zijn aan de gevraagde lengte voordat je kunt goedkeuren.
        </p>
      )}
    </div>
  );
}
