import { FormEvent, useState } from 'react';
import { SupabaseClient } from '@supabase/supabase-js';
import { SupabaseConfig, getEnvSupabaseConfig, saveSupabaseConfig } from '@/lib/supabase';
import { Clapperboard, Lock, AlertTriangle, ChevronDown, Loader2 } from 'lucide-react';

interface Props {
  config: SupabaseConfig;
  supabase: SupabaseClient | null;
  onConfigSave: (cfg: SupabaseConfig) => void;
  onEnterLocalPreview: () => void;
}

export default function LoginScreen({ config, supabase, onConfigSave, onEnterLocalPreview }: Props) {
  const hasEnv = !!getEnvSupabaseConfig();
  const [showConn, setShowConn] = useState(!supabase);
  const [url, setUrl] = useState(config.url);
  const [anonKey, setAnonKey] = useState(config.anonKey);
  const [connMsg, setConnMsg] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleSaveConn(e: FormEvent) {
    e.preventDefault();
    const err = saveSupabaseConfig({ url, anonKey });
    if (err) {
      setConnMsg(err);
      return;
    }
    setConnMsg(null);
    onConfigSave({ url: url.trim().replace(/\/+$/, ''), anonKey: anonKey.trim() });
    setShowConn(false);
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    if (!supabase) {
      setError('Vul eerst de Supabase-URL en publieke anon key in.');
      setShowConn(true);
      return;
    }
    if (!email.trim() || !password) {
      setError('Vul je e-mailadres en wachtwoord in.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error: authErr } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (authErr) {
      setError('Inloggen mislukt. Controleer je e-mailadres en wachtwoord.');
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5 text-emerald-700 dark:text-emerald-400">
            <Clapperboard className="h-6 w-6 shrink-0" />
            <span className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              AI-seriestudio
            </span>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Privé-studio. Log in met Supabase voor cloud-MP4’s, of test direct lokaal in je browser.
          </p>
        </div>

        <form
          onSubmit={handleLogin}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
        >
          <h1 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Lock className="h-4 w-4 text-slate-400" />
            Inloggen
          </h1>

          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">E-mailadres</span>
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="jouw@email.nl"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Wachtwoord</span>
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </label>

          {error && (
            <p className="rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </p>
          )}

          <button
            type="submit"
            disabled={busy || !supabase}
            className="w-full min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm px-4 py-2.5 inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Inloggen
          </button>
        </form>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5">
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Geen database nodig voor script-analyse &amp; live voorbeeld. Je browser slaat concepten dan zelf op.
          </p>
          <button
            type="button"
            onClick={onEnterLocalPreview}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-medium px-4 py-2"
          >
            Direct lokaal werken (zonder database)
          </button>
        </div>

        {!hasEnv && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowConn((s) => !s)}
              className="w-full min-h-[44px] px-5 py-3 flex items-center justify-between text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50"
            >
              <span>Supabase-koppeling {supabase ? '(ingesteld)' : '(nog instellen)'}</span>
              <ChevronDown className={`h-4 w-4 transition-transform ${showConn ? 'rotate-180' : ''}`} />
            </button>
            {showConn && (
              <form onSubmit={handleSaveConn} className="px-5 pb-5 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Vul hier alleen je publieke Project URL en <strong>anon</strong> key in (niet je geheime service_role key).
                </p>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Supabase Project URL</span>
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://xxxx.supabase.co"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Publieke anon key</span>
                  <input
                    type="password"
                    value={anonKey}
                    onChange={(e) => setAnonKey(e.target.value)}
                    placeholder="eyJ..."
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-mono"
                  />
                </label>
                {connMsg && (
                  <p className="text-xs text-red-600 dark:text-red-400">{connMsg}</p>
                )}
                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium px-4 py-2"
                >
                  Koppeling opslaan
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
