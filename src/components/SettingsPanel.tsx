import { useState } from 'react';
import { Settings, isConfigured, sbRequest, NOT_CONFIGURED } from '@/lib/api';
import { Settings as SettingsIcon, Loader2, PlugZap, CheckCircle2, XCircle } from 'lucide-react';

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
}

export default function SettingsPanel({ settings, onChange }: Props) {
  const [open, setOpen] = useState(!isConfigured(settings));
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  const configured = isConfigured(settings);

  function testConnection() {
    if (!configured) {
      setTestResult(NOT_CONFIGURED);
      return;
    }
    setTesting(true);
    setTestResult(null);
    sbRequest<unknown>(settings, 'jobs?limit=1').then((res) => {
      setTesting(false);
      if (res.ok) {
        setTestResult('OK: de verbinding werkt.');
      } else if (res.status === 404) {
        setTestResult('Fout 404: de tabel "jobs" bestaat niet in dit project.');
      } else if (res.status === 401 || res.status === 403) {
        setTestResult('Controleer je key.');
      } else {
        setTestResult(res.message);
      }
    });
  }

  function save() {
    try {
      localStorage.setItem('avp_settings', JSON.stringify(settings));
    } catch {
      /* opslag niet beschikbaar */
    }
    setOk(true);
    setTimeout(() => setOk(false), 2000);
  }

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2 font-medium text-slate-900 dark:text-white">
          <SettingsIcon className="h-5 w-5 text-slate-500" aria-hidden />
          Instellingen
          {!configured && (
            <span className="text-xs font-normal rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200 px-2 py-0.5">
              Niet ingesteld
            </span>
          )}
        </span>
        <span className="text-slate-400 text-sm select-none">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="px-4 pb-4 space-y-3 border-t border-slate-200 dark:border-slate-700 pt-3">
          <label className="block">
            <span className="text-sm text-slate-700 dark:text-slate-300">Supabase Project URL</span>
            <input
              type="url"
              value={settings.url}
              onChange={(e) => onChange({ ...settings, url: e.target.value })}
              placeholder="https://xxxx.supabase.co"
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </label>
          <label className="block">
            <span className="text-sm text-slate-700 dark:text-slate-300">Supabase key</span>
            <input
              type="password"
              value={settings.key}
              onChange={(e) => onChange({ ...settings, key: e.target.value })}
              placeholder="eyJ… of sb_publishable_…"
              className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={testConnection}
              disabled={testing}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />}
              Verbind-test
            </button>
            <button
              onClick={save}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-sm font-medium"
            >
              {ok ? <CheckCircle2 className="h-4 w-4" /> : null}
              Opslaan
            </button>
            {ok && <span className="text-sm text-emerald-600 dark:text-emerald-400">Opgeslagen.</span>}
          </div>

          {testResult !== null && (
            <p className="text-sm flex items-center gap-1.5">
              {testResult.startsWith('OK') ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <XCircle className="h-4 w-4 text-red-600" />
              )}
              <span className={testResult.startsWith('OK') ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}>
                {testResult}
              </span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}
