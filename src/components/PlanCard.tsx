import { useState } from 'react';
import { Plan, PlanEvidenceItem, parseEvidence, parseParams, confidenceBadge, planStatusLabel, formatDateTime } from '@/lib/api';
import { Check, X, ChevronDown, ChevronUp, CalendarClock, BarChart3 } from 'lucide-react';

interface Props {
  plan: Plan;
  onApprove: (p: Plan) => void;
  onReject: (p: Plan) => void;
  onEditPublishAt?: (p: Plan, publishAtIso: string | null) => void;
  busy?: boolean;
  showTags?: boolean;
}

function paramsSummary(p: Plan): string {
  const params = parseParams(p.params);
  const parts: string[] = [];
  if (params.seconds != null) parts.push(`${params.seconds}s`);
  if (params.ar) parts.push(params.ar === 'custom' && params.width && params.height ? `${params.width}×${params.height}` : params.ar);
  if (params.quality) parts.push(`kwaliteit: ${params.quality}`);
  if (params.theme) parts.push(`thema: ${params.theme}`);
  if (params.characters?.length) parts.push(`${params.characters.length} personages`);
  return parts.length ? parts.join(' · ') : 'Geen instellingen meegegeven.';
}

export default function PlanCard({ plan, onApprove, onReject, onEditPublishAt, busy, showTags }: Props) {
  const [showEvidence, setShowEvidence] = useState(false);
  const [editTime, setEditTime] = useState(false);
  const [timeValue, setTimeValue] = useState(plan.publish_at ? plan.publish_at.slice(0, 16) : '');

  const badge = confidenceBadge(plan.confidence);
  const evidence: PlanEvidenceItem[] = parseEvidence(plan.evidence);

  function saveTime() {
    if (!onEditPublishAt) return;
    onEditPublishAt(plan, timeValue ? new Date(timeValue).toISOString() : null);
    setEditTime(false);
  }

  return (
    <li className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center gap-2 justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium rounded-full bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-2 py-0.5">
            {planStatusLabel(plan.status)}
          </span>
          <span className={`text-xs font-medium rounded-full px-2 py-0.5 ${badge.cls}`}>{badge.label}</span>
          <span className="text-xs text-slate-500 dark:text-slate-400">#{plan.id}</span>
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400">Gemaakt: {formatDateTime(plan.created_at)}</span>
      </div>

      <h3 className="font-medium text-slate-900 dark:text-white break-words">{plan.title || '(geen titel)'}</h3>

      {plan.description && (
        <p className="text-sm text-slate-700 dark:text-slate-300 whitespace-pre-wrap break-words">{plan.description}</p>
      )}
      {plan.rationale && (
        <p className="text-sm text-slate-600 dark:text-slate-400 whitespace-pre-wrap break-words">
          <span className="font-medium">Reden: </span>
          {plan.rationale}
        </p>
      )}

      <p className="text-sm text-slate-700 dark:text-slate-300 flex items-start gap-1.5">
        <BarChart3 className="h-4 w-4 mt-0.5 shrink-0 text-slate-400" />
        {paramsSummary(plan)}
      </p>

      {showTags && plan.tags && (
        <div className="flex flex-wrap gap-1.5">
          {plan.tags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean)
            .map((t) => (
              <span key={t} className="text-xs rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 px-2 py-0.5">
                {t}
              </span>
            ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
        <CalendarClock className="h-4 w-4 text-slate-400" />
        <span>Gepland: {formatDateTime(plan.publish_at)}</span>
        {onEditPublishAt && !editTime && (
          <button onClick={() => setEditTime(true)} className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline">
            Wijzig
          </button>
        )}
      </div>
      {editTime && onEditPublishAt && (
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="datetime-local"
            value={timeValue}
            onChange={(e) => setTimeValue(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-1.5 text-sm"
          />
          <button
            onClick={saveTime}
            className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-medium"
          >
            Opslaan
          </button>
          <button onClick={() => setEditTime(false)} className="text-xs text-slate-500 hover:underline">
            Annuleren
          </button>
        </div>
      )}

      {evidence.length > 0 && (
        <div>
          <button
            onClick={() => setShowEvidence((v) => !v)}
            className="inline-flex items-center gap-1 text-sm text-slate-600 dark:text-slate-300 hover:underline"
          >
            {showEvidence ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            Waarom deze keuze?
          </button>
          {showEvidence && (
            <ul className="mt-2 space-y-1 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3">
              {evidence.map((e, i) => (
                <li key={i} className="text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-medium">{e.metric ?? '—'}</span>
                  {e.value != null && e.value !== '' ? `: ${e.value}` : ''}
                  {e.note ? ` — ${e.note}` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {plan.status !== 'approved' && (
          <button
            onClick={() => onApprove(plan)}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-sm font-medium disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            Goedkeuren
          </button>
        )}
        {plan.status !== 'rejected' && (
          <button
            onClick={() => onReject(plan)}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 px-3 py-1.5 text-sm font-medium hover:bg-red-50 dark:hover:bg-red-900/30 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
            Afwijzen
          </button>
        )}
      </div>
    </li>
  );
}
