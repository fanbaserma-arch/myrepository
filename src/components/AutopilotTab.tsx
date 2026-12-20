import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Settings,
  Plan,
  AutopilotData,
  SettingsRow,
  RequestRow,
  sbRequest,
  insertRequest,
  mergeSettingsData,
} from '@/lib/api';
import { Loader2, Bot, Play, ShieldAlert, ToggleLeft, ToggleRight } from 'lucide-react';
import PlanCard from '@/components/PlanCard';

interface Props {
  settings: Settings;
}

export default function AutopilotTab({ settings }: Props) {
  const [data, setData] = useState<AutopilotData>(() => mergeSettingsData(null).autopilot ?? {});
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [lowData, setLowData] = useState(false); // gezet door worker-antwoord (zie runRequest)
  const [confirmKill, setConfirmKill] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    const res = await sbRequest<SettingsRow[]>(settings, 'settings?id=eq.1&select=*');
    if (res.ok) {
      const row = Array.isArray(res.data) ? res.data[0] ?? null : null;
      const merged = mergeSettingsData(row?.data ?? null);
      setData(merged.autopilot ?? {});
      setLoaded(true);
      setLoadError(null);
      setNotFound(false);
    } else if (res.status === 404) {
      setNotFound(true);
      setLoadError(null);
      setLoaded(true);
    } else {
      setLoadError(res.status === 401 || res.status === 403 ? 'Controleer je key.' : res.message);
    }
  }, [settings]);

  const loadPlans = useCallback(async () => {
    const res = await sbRequest<Plan[]>(settings, 'plans?order=id.desc&limit=20');
    if (res.ok) {
      setPlans(Array.isArray(res.data) ? res.data : []);
    } else if (res.status !== 404) {
      // plans ontbreken is geen fout hier; tab toont dan alleen de instellingen
      setPlans([]);
    } else {
      setPlans([]);
    }
  }, [settings]);

  useEffect(() => {
    load();
    loadPlans();
  }, [load, loadPlans]);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  async function saveAutopilot(next: AutopilotData) {
    setSaving(true);
    const cur = await sbRequest<SettingsRow[]>(settings, 'settings?id=eq.1&select=*');
    let mergedData = mergeSettingsData(null);
    if (cur.ok) {
      const row = Array.isArray(cur.data) ? cur.data[0] ?? null : null;
      mergedData = mergeSettingsData(row?.data ?? null);
    }
    mergedData.autopilot = next;
    const res = await sbRequest<unknown>(settings, 'settings?id=eq.1', {
      method: 'PATCH',
      body: JSON.stringify({ ...mergedData, updated_at: new Date().toISOString() }),
    });
    setSaving(false);
    if (res.ok) {
      setData(next);
      setSavedFlash(true);
      setTimeout(() => setSavedFlash(false), 2000);
    } else if (res.status === 401 || res.status === 403) {
      setLoadError('Controleer je key.');
    } else {
      setLoadError(res.message);
    }
  }

  function update(patch: Partial<AutopilotData>) {
    setData((d) => ({ ...d, ...patch }));
  }

  async function runRequest(kind: string, afterDone?: (row: RequestRow) => void) {
    setActionMsg(null);
    setBusyAction(kind);
    const ins = await insertRequest(settings, { kind });
    if (!ins.ok) {
      setBusyAction(null);
      setActionMsg(ins.status === 404 ? 'Deze functie is nog niet geactiveerd (fase 3).' : ins.message);
      return;
    }
    const row = Array.isArray(ins.data) ? ins.data[0] ?? null : null;
    if (!row || typeof row.id !== 'number') {
      setBusyAction(null);
      setActionMsg('Aanvraag verstuurd, maar ik kon de voortgang niet volgen.');
      return;
    }
    const started = Date.now();
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      if (Date.now() - started > 60000) {
        if (pollRef.current) clearInterval(pollRef.current);
        setBusyAction(null);
        setActionMsg('Geen antwoord: staat de Colab-notebook aan?');
        return;
      }
      const poll = await sbRequest<RequestRow[]>(settings, `requests?id=eq.${row.id}&select=*`);
      if (!poll.ok || !Array.isArray(poll.data) || poll.data.length === 0) return;
      const r = poll.data[0];
      if (r.status === 'done') {
        if (pollRef.current) clearInterval(pollRef.current);
        setBusyAction(null);
        const result = (r.result && typeof r.result === 'object' ? r.result : {}) as Record<string, unknown>;
        const videos = result.video_count ?? result.videos_analysed;
        if (typeof videos === 'number' && videos < 10) setLowData(true);
        afterDone?.(r);
      } else if (r.status === 'error') {
        if (pollRef.current) clearInterval(pollRef.current);
        setBusyAction(null);
        const res = r.result as { message?: string } | null;
        setActionMsg(res?.message ?? 'De aanvraag is mislukt in de worker.');
      }
    }, 3000);
  }

  async function killSwitch() {
    setConfirmKill(false);
    await saveAutopilot({ ...data, enabled: false });
    await runRequest('kill_switch', () => {
      setActionMsg('Noodstop uitgevoerd: autopilot staat uit.');
    });
  }

  async function setPlanStatus(p: Plan, status: 'approved' | 'rejected') {
    const res = await sbRequest<unknown>(settings, `plans?id=eq.${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      loadPlans();
    } else {
      setActionMsg(res.status === 401 || res.status === 403 ? 'Controleer je key.' : res.message);
    }
  }

  async function editPublishAt(p: Plan, publishAtIso: string | null) {
    const res = await sbRequest<unknown>(settings, `plans?id=eq.${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ publish_at: publishAtIso }),
    });
    if (res.ok) {
      loadPlans();
    } else {
      setActionMsg(res.status === 401 || res.status === 403 ? 'Controleer je key.' : res.message);
    }
  }

  if (notFound) {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Autopilot</h2>
        <div className="flex items-start gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3 py-3 text-sm text-slate-700 dark:text-slate-300">
          <ShieldAlert className="h-4 w-4 mt-0.5 shrink-0 text-slate-400" />
          Deze functie is nog niet geactiveerd (fase 3).
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Autopilot</h2>

      <div className="rounded-lg bg-amber-50 dark:bg-amber-900/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
        Autopilot doet voorstellen op basis van jouw kanaaldata. Het is geen garantie voor viral.
      </div>

      {loadError && (
        <p className="rounded-lg bg-red-50 dark:bg-red-900/40 border border-red-200 dark:border-red-800 px-3 py-2 text-sm text-red-800 dark:text-red-200">
          {loadError}
        </p>
      )}

      {loaded && !loadError && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-900 dark:text-white">Autopilot aan</span>
            <button
              onClick={() => saveAutopilot({ ...data, enabled: !data.enabled })}
              disabled={saving}
              className="inline-flex items-center gap-1.5 text-sm text-slate-700 dark:text-slate-200 disabled:opacity-50"
              aria-pressed={!!data.enabled}
            >
              {data.enabled ? (
                <ToggleRight className="h-6 w-6 text-emerald-600" />
              ) : (
                <ToggleLeft className="h-6 w-6 text-slate-400" />
              )}
              {data.enabled ? 'Aan' : 'Uit'}
            </button>
          </div>

          <div>
            <span className="text-sm text-slate-700 dark:text-slate-300">Modus</span>
            <div className="mt-1 space-y-1">
              <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <input
                  type="radio"
                  name="apmode"
                  checked={data.mode !== 'auto'}
                  onChange={() => update({ mode: 'approve' })}
                  onBlur={() => saveAutopilot({ ...data, mode: 'approve' })}
                  className="h-4 w-4 text-emerald-600 focus:ring-emerald-500"
                />
                Voorstellen goedkeuren (aanbevolen)
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400" title="Alleen na bewezen kwaliteit en YouTube API-audit">
                <input type="radio" name="apmode" disabled className="h-4 w-4" />
                Volledig automatisch — alleen na bewezen kwaliteit en YouTube API-audit
              </label>
            </div>
          </div>

          <label className="block">
            <span className="text-sm text-slate-700 dark:text-slate-300">Maximaal aantal video's per week (1–14)</span>
            <input
              type="number"
              min={1}
              max={14}
              value={data.max_per_week ?? 3}
              onChange={(e) => update({ max_per_week: e.target.value === '' ? NaN : Number(e.target.value) })}
              onBlur={() => {
                const v = data.max_per_week ?? 3;
                const clamped = !Number.isFinite(v) ? 3 : Math.min(14, Math.max(1, Math.round(v)));
                saveAutopilot({ ...data, max_per_week: clamped });
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm"
            />
          </label>

          <label className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={data.require_sources ?? true}
              onChange={(e) => saveAutopilot({ ...data, require_sources: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-500"
            />
            Voorstellen moeten onderbouwde bronnen (kanaaldata) bevatten
          </label>

          <label className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
            <input type="checkbox" checked={false} disabled className="h-4 w-4" />
            Zelf publiceren — alleen na bewezen kwaliteit en YouTube API-audit
          </label>

          <label className="block">
            <span className="text-sm text-slate-700 dark:text-slate-300">Niche</span>
            <input
              type="text"
              value={data.niche ?? ''}
              maxLength={200}
              onChange={(e) => update({ niche: e.target.value })}
              onBlur={() => saveAutopilot({ ...data, niche: (data.niche ?? '').trim() })}
              placeholder="bijv. natuurfilmologie voor kinderen"
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm"
            />
          </label>

          <label className="block">
            <span className="text-sm text-slate-700 dark:text-slate-300">Taal</span>
            <input
              type="text"
              value={data.language ?? 'nl'}
              maxLength={20}
              onChange={(e) => update({ language: e.target.value })}
              onBlur={() => saveAutopilot({ ...data, language: (data.language ?? 'nl').trim() || 'nl' })}
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm"
            />
          </label>

          <label className="block">
            <span className="text-sm text-slate-700 dark:text-slate-300">Onderwerpen om te vermijden</span>
            <textarea
              value={data.topics_avoid ?? ''}
              maxLength={500}
              onChange={(e) => update({ topics_avoid: e.target.value })}
              onBlur={() => saveAutopilot({ ...data, topics_avoid: (data.topics_avoid ?? '').trim() })}
              rows={2}
              placeholder="bijv. politiek, horror"
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm"
            />
          </label>

          {savedFlash && <p className="text-sm text-emerald-700 dark:text-emerald-400">Instellingen opgeslagen.</p>}
        </section>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => runRequest('channel_analysis', () => setActionMsg('Kanaalanalyse klaar.'))}
          disabled={busyAction !== null}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
        >
          {busyAction === 'channel_analysis' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Bot className="h-4 w-4" />}
          Analyseer kanaal
        </button>
        <button
          onClick={() => runRequest('autopilot_plan', () => { setActionMsg('Weekvoorstel klaar.'); loadPlans(); })}
          disabled={busyAction !== null}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-sm font-medium disabled:opacity-50"
        >
          {busyAction === 'autopilot_plan' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
          Maak weekvoorstel
        </button>
        <button
          onClick={() => setConfirmKill(true)}
          disabled={busyAction !== null}
          className="inline-flex items-center gap-2 rounded-lg bg-red-600 hover:bg-red-700 text-white px-3 py-2 text-sm font-medium disabled:opacity-50"
        >
          <ShieldAlert className="h-4 w-4" />
          Noodstop
        </button>
      </div>

      {busyAction && (
        <p className="text-sm text-slate-600 dark:text-slate-300 flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin" />
          Aanvraag lopend… dit kan tot een minuut duren.
        </p>
      )}
      {actionMsg && <p className="text-sm text-slate-700 dark:text-slate-300">{actionMsg}</p>}

      {lowData && (
        <p className="rounded-lg bg-amber-50 dark:bg-amber-900/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
          Weinig data: dit zijn testvoorstellen, geen voorspellingen.
        </p>
      )}

      {plans !== null && plans.length === 0 && (
        <p className="text-sm text-slate-500 dark:text-slate-400">Nog geen voorstellen gevonden.</p>
      )}

      <ul className="space-y-3">
        {(plans ?? []).map((p) => (
          <PlanCard
            key={p.id}
            plan={p}
            onApprove={(pl) => setPlanStatus(pl, 'approved')}
            onReject={(pl) => setPlanStatus(pl, 'rejected')}
            onEditPublishAt={editPublishAt}
            busy={busyAction !== null}
            showTags
          />
        ))}
      </ul>

      {confirmKill && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-4 shadow-xl space-y-3">
            <h3 className="font-medium text-slate-900 dark:text-white">Noodstop uitvoeren?</h3>
            <p className="text-sm text-slate-700 dark:text-slate-300">
              Autopilot wordt direct uitgezet en de worker krijgt een stop-signaal. Lopende video-jobs worden niet
              geannuleerd.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmKill(false)}
                className="rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Annuleren
              </button>
              <button
                onClick={killSwitch}
                className="rounded-lg bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 text-sm font-medium"
              >
                Noodstop
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
