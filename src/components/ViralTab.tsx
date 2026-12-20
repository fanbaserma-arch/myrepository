import { useCallback, useEffect, useState } from 'react';
import { Settings, Plan, sbRequest, insertRequest } from '@/lib/api';
import { Loader2, Sparkles } from 'lucide-react';
import PlanCard from '@/components/PlanCard';

interface Props {
  settings: Settings;
}

export default function ViralTab({ settings }: Props) {
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [requestMsg, setRequestMsg] = useState<string | null>(null);
  const [rowBusy, setRowBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await sbRequest<Plan[]>(settings, 'plans?order=id.desc&limit=50');
    if (res.ok) {
      setPlans(Array.isArray(res.data) ? res.data : []);
      setDisabled(false);
      setError(null);
    } else if (res.status === 404) {
      setDisabled(true);
      setError(null);
    } else {
      setDisabled(false);
      setError(res.status === 401 || res.status === 403 ? 'Controleer je key.' : res.message);
    }
  }, [settings]);

  useEffect(() => {
    load();
  }, [load]);

  async function requestProposal() {
    setBusy(true);
    setRequestMsg(null);
    const res = await insertRequest(settings, { kind: 'viral_plan' });
    setBusy(false);
    if (res.ok) {
      setRequestMsg('Aanvraag verstuurd. Er wordt een voorstel voor je gemaakt.');
    } else if (res.status === 404) {
      setRequestMsg('Deze functie is nog niet geactiveerd (fase 3).');
    } else if (res.status === 401 || res.status === 403) {
      setRequestMsg('Controleer je key.');
    } else {
      setRequestMsg(res.message);
    }
  }

  async function setPlanStatus(p: Plan, status: 'approved' | 'rejected') {
    setRowBusy(true);
    const res = await sbRequest<unknown>(settings, `plans?id=eq.${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    setRowBusy(false);
    if (res.ok) {
      load();
    } else if (res.status === 401 || res.status === 403) {
      setError('Controleer je key.');
    } else {
      setError(res.message);
    }
  }

  async function editPublishAt(p: Plan, publishAtIso: string | null) {
    setRowBusy(true);
    const res = await sbRequest<unknown>(settings, `plans?id=eq.${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ publish_at: publishAtIso }),
    });
    setRowBusy(false);
    if (res.ok) {
      load();
    } else if (res.status === 401 || res.status === 403) {
      setError('Controleer je key.');
    } else {
      setError(res.message);
    }
  }

  const requestBtn = (
    <button
      onClick={requestProposal}
      disabled={busy}
      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-sm font-medium disabled:opacity-50"
    >
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
      Voorstel laten maken
    </button>
  );

  if (disabled) {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Viral reeks</h2>
      <div className="flex items-start gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3 py-3 text-sm text-slate-700 dark:text-slate-300">
          Deze functie is nog niet geactiveerd (fase 3).
        </div>
        {requestBtn}
        {requestMsg && <p className="text-sm text-slate-700 dark:text-slate-300">{requestMsg}</p>}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Viral reeks</h2>
        {requestBtn}
      </div>

      {requestMsg && <p className="text-sm text-slate-700 dark:text-slate-300">{requestMsg}</p>}
      {error && (
        <p className="rounded-lg bg-red-50 dark:bg-red-900/40 border border-red-200 dark:border-red-800 px-3 py-2 text-sm text-red-800 dark:text-red-200">
          {error}
        </p>
      )}

      {plans !== null && plans.length === 0 && !error && (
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
            busy={rowBusy}
            showTags
          />
        ))}
      </ul>
    </div>
  );
}
