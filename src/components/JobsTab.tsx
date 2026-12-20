import { useEffect, useState } from 'react';
import { Settings, Job, parseParams, parsePlan, parseProgress, sbRequest, statusLabel, truncate } from '@/lib/api';
import { Loader2, RefreshCw, Download, Copy, Trash2, Ban, RotateCcw, X } from 'lucide-react';
import PlanEditor from '@/components/PlanEditor';

interface Props {
  settings: Settings;
  onDuplicate: (params: Record<string, unknown>) => void;
}

export default function JobsTab({ settings, onDuplicate }: Props) {
  const [jobs, setJobs] = useState<Job[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Job | null>(null);
  const [actionBusyId, setActionBusyId] = useState<number | null>(null);

  async function load(silent = false) {
    if (!silent) setLoading(true);
    const res = await sbRequest<Job[]>(settings, 'jobs?order=id.desc&limit=15&select=*');
    if (!silent) setLoading(false);
    if (res.ok) {
      setJobs(Array.isArray(res.data) ? res.data : []);
      setError(null);
    } else {
      setError(
        res.status === 404
          ? 'Fout 404: de tabel "jobs" bestaat niet in dit project.'
          : res.status === 401 || res.status === 403
            ? 'Controleer je key.'
            : res.message,
      );
    }
  }

  useEffect(() => {
    load();
    const t = setInterval(() => load(true), 6000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.url, settings.key]);

  async function patchJob(job: Job, body: Record<string, unknown>) {
    setActionBusyId(job.id);
    const res = await sbRequest<unknown>(settings, `jobs?id=eq.${job.id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
    setActionBusyId(null);
    if (res.ok) {
      load(true);
    } else if (res.status === 401 || res.status === 403) {
      setError('Controleer je key.');
    } else {
      setError(res.message);
    }
  }

  async function deleteJob(job: Job) {
    setActionBusyId(job.id);
    const res = await sbRequest<unknown>(settings, `jobs?id=eq.${job.id}`, { method: 'DELETE' });
    setActionBusyId(null);
    setDeleteTarget(null);
    if (res.ok) {
      load(true);
    } else if (res.status === 401 || res.status === 403) {
      setError('Controleer je key.');
    } else {
      setError(res.message);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Jobs</h2>
        <button
          onClick={() => load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Verversen
        </button>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        De Colab-notebook moet openstaan en draaien om jobs te verwerken.
      </p>

      {error && (
        <p className="rounded-lg bg-red-50 dark:bg-red-900/40 border border-red-200 dark:border-red-800 px-3 py-2 text-sm text-red-800 dark:text-red-200">
          {error}
        </p>
      )}

      {!error && jobs !== null && jobs.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400">Nog geen jobs gevonden.</p>
      )}

      <ul className="space-y-3">
        {(jobs ?? []).map((job) => {
          const p = parseParams(job.params);
          const st = statusLabel(job.status);
          const progress = parseProgress(job.status);
          const plan = parsePlan(job.plan);
          const busyHere = actionBusyId === job.id;

          return (
            <li
              key={job.id}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-2"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className={`text-xs font-medium rounded-full px-2 py-0.5 ${st.cls}`}>{st.label}</span>
                <span className="text-xs text-slate-500 dark:text-slate-400">#{job.id}</span>
                {p.seconds != null && <span className="text-xs text-slate-500 dark:text-slate-400">{p.seconds}s</span>}
                {p.ar && <span className="text-xs text-slate-500 dark:text-slate-400">{p.ar === 'custom' ? `${p.width}×${p.height}` : p.ar}</span>}
                {p.quality && <span className="text-xs text-slate-500 dark:text-slate-400">{p.quality}</span>}
              </div>

              {progress && (
                <div>
                  <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{ width: `${Math.min(100, Math.round((progress.k / progress.n) * 100))}%` }}
                    />
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Segment {progress.k} van {progress.n}
                  </p>
                </div>
              )}

              {(p.description || p.script) && (
                <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words">
                  {truncate(p.description || p.script || '', 80)}
                </p>
              )}

              {job.error && (
                <p className="text-sm text-red-700 dark:text-red-300 break-words">{truncate(job.error, 500)}</p>
              )}

              {job.video_url && (
                <div className="space-y-2">
                  <video controls src={job.video_url} className="w-full max-w-sm rounded-lg bg-black" preload="metadata" />
                  <a
                    href={job.video_url}
                    download
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400 hover:underline"
                  >
                    <Download className="h-4 w-4" />
                    Video downloaden
                  </a>
                </div>
              )}

              {plan && job.status === 'plan_ready' && (
                <PlanEditor settings={settings} job={job} onDone={() => load(true)} />
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                {busyHere ? (
                  <Loader2 className="h-4 w-4 animate-spin text-slate-400 self-center" />
                ) : (
                  <>
                    {(job.status === 'error' || job.status === 'cancelled') && (
                      <button
                        onClick={() => patchJob(job, { status: 'queued', error: null, video_url: null })}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Opnieuw
                      </button>
                    )}
                    {(job.status === 'queued' || job.status === 'plan_requested') && (
                      <button
                        onClick={() => patchJob(job, { status: 'cancelled' })}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-800 px-2.5 py-1 text-xs text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/30"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Annuleer
                      </button>
                    )}
                    <button
                      onClick={() => onDuplicate(p as unknown as Record<string, unknown>)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-2.5 py-1 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Dupliceer
                    </button>
                    <button
                      onClick={() => setDeleteTarget(job)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-800 px-2.5 py-1 text-xs text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Verwijder
                    </button>
                  </>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {jobs === null && !error && (
        <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" />
          Laden…
        </div>
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-4 shadow-xl space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-medium text-slate-900 dark:text-white">Verwijderen?</h3>
              <button
                onClick={() => setDeleteTarget(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="Sluiten"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-sm text-slate-700 dark:text-slate-300">
              Job #{deleteTarget.id} wordt definitief verwijderd, samen met de bijbehorende video. Dit kan niet
              ongedaan worden gemaakt.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Annuleren
              </button>
              <button
                onClick={() => deleteJob(deleteTarget)}
                className="rounded-lg bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 text-sm font-medium"
              >
                Verwijderen
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
