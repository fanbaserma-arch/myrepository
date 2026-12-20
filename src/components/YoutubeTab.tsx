import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Settings,
  UploadRow,
  SettingsRow,
  RequestRow,
  sbRequest,
  insertRequest,
  mergeSettingsData,
  formatDateTime,
} from '@/lib/api';
import { Loader2, Youtube, Link2, Unlink, RefreshCw, ListChecks } from 'lucide-react';

interface Props {
  settings: Settings;
}

const CHECKLIST: string[] = [
  'Maak een project aan in Google Cloud Console.',
  'Zet daar de YouTube Data API v3, YouTube Analytics API en YouTube Reporting API aan.',
  'Configureer het OAuth consent screen en publiceer de app naar "in productie".',
  'Maak een OAuth-client (desktop-app) aan.',
  'Vraag een refresh token op voor je eigen kanaal.',
  'Zet dat refresh token in de Colab Secrets van de notebook.',
];

function uploadStatusBadge(status: string | null): { label: string; cls: string } {
  switch (status) {
    case 'public':
      return { label: 'Openbaar', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200' };
    case 'scheduled':
      return { label: 'Gepland', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200' };
    case 'private':
      return { label: 'Privé', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200' };
    case 'failed':
      return { label: 'Mislukt', cls: 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200' };
    default:
      return { label: status?.trim() || 'Onbekend', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200' };
  }
}

export default function YoutubeTab({ settings }: Props) {
  const [connected, setConnected] = useState<boolean | null>(null);
  const [channelTitle, setChannelTitle] = useState<string | null>(null);
  const [lastCheck, setLastCheck] = useState<string | null>(null);
  const [uploads, setUploads] = useState<UploadRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [disabled, setDisabled] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkMsg, setCheckMsg] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    const [settingsRes, uploadsRes] = await Promise.all([
      sbRequest<SettingsRow[]>(settings, 'settings?id=eq.1&select=*'),
      sbRequest<UploadRow[]>(settings, 'uploads?order=id.desc&limit=50'),
    ]);

    const statusOf = (r: typeof settingsRes | typeof uploadsRes) => (r.ok ? null : r.status);
    if (statusOf(settingsRes) === 404 || statusOf(uploadsRes) === 404) {
      setDisabled(true);
      setError(null);
      return;
    }

    const msgFor = (r: typeof settingsRes | typeof uploadsRes) =>
      r.ok ? null : r.status === 401 || r.status === 403 ? 'Controleer je key.' : r.message;
    const fail = msgFor(settingsRes) ?? msgFor(uploadsRes);
    if (fail) {
      setError(fail);
      return;
    }

    setError(null);
    setDisabled(false);
    const merged = mergeSettingsData(settingsRes.ok ? (Array.isArray(settingsRes.data) ? settingsRes.data[0]?.data ?? null : null) : null);
    setConnected(!!merged.youtube?.connected);
    setChannelTitle(merged.youtube?.channel_title ?? null);
    setLastCheck(merged.youtube?.last_check ?? null);
    setUploads(uploadsRes.ok && Array.isArray(uploadsRes.data) ? uploadsRes.data : []);
  }, [settings]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  async function checkConnection() {
    setCheckMsg(null);
    setChecking(true);
    const ins = await insertRequest(settings, { kind: 'youtube_check' });
    if (!ins.ok) {
      setChecking(false);
      setCheckMsg(ins.status === 404 ? 'Deze functie is nog niet geactiveerd (fase 3).' : ins.message);
      return;
    }
    const row = Array.isArray(ins.data) ? ins.data[0] ?? null : null;
    if (!row || typeof row.id !== 'number') {
      setChecking(false);
      setCheckMsg('Aanvraag verstuurd, maar ik kon de voortgang niet volgen.');
      return;
    }
    const started = Date.now();
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      if (Date.now() - started > 60000) {
        if (pollRef.current) clearInterval(pollRef.current);
        setChecking(false);
        setCheckMsg('Geen antwoord: staat de Colab-notebook aan?');
        return;
      }
      const poll = await sbRequest<RequestRow[]>(settings, `requests?id=eq.${row.id}&select=*`);
      if (!poll.ok || !Array.isArray(poll.data) || poll.data.length === 0) return;
      const r = poll.data[0];
      if (r.status === 'done') {
        if (pollRef.current) clearInterval(pollRef.current);
        setChecking(false);
        const res = r.result as { message?: string } | null;
        setCheckMsg(res?.message ?? 'Koppeling gecontroleerd.');
        load();
      } else if (r.status === 'error') {
        if (pollRef.current) clearInterval(pollRef.current);
        setChecking(false);
        const res = r.result as { message?: string } | null;
        setCheckMsg(res?.message ?? 'De controle is mislukt in de worker.');
      }
    }, 3000);
  }

  if (disabled) {
    return (
      <div className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">YouTube</h2>
        <div className="flex items-start gap-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3 py-3 text-sm text-slate-700 dark:text-slate-300">
          <ListChecks className="h-4 w-4 mt-0.5 shrink-0 text-slate-400" />
          Deze functie is nog niet geactiveerd (fase 3).
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-slate-900 dark:text-white">YouTube</h2>

      {error ? (
        <p className="rounded-lg bg-red-50 dark:bg-red-900/40 border border-red-200 dark:border-red-800 px-3 py-2 text-sm text-red-800 dark:text-red-200">
          {error}
        </p>
      ) : (
        <>
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm flex items-start gap-3">
            <Youtube className={`h-8 w-8 shrink-0 ${connected ? 'text-red-600' : 'text-slate-400'}`} />
            <div className="min-w-0">
              <p className="font-medium text-slate-900 dark:text-white">
                {connected === null ? 'Laden…' : connected ? 'Gekoppeld' : 'Niet gekoppeld'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 break-words">
                {connected ? channelTitle || 'Kanaalnaam onbekend' : 'Er is nog geen YouTube-kanaal gekoppeld.'}
              </p>
              {lastCheck && (
                <p className="text-xs text-slate-500 dark:text-slate-400">Laatste controle: {formatDateTime(lastCheck)}</p>
              )}
            </div>
            {connected ? <Link2 className="ml-auto h-5 w-5 text-emerald-600" /> : <Unlink className="ml-auto h-5 w-5 text-slate-400" />}
          </div>

          <button
            onClick={checkConnection}
            disabled={checking}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-600 px-3 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
          >
            {checking ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Controleer koppeling
          </button>

          {checking && (
            <p className="text-sm text-slate-600 dark:text-slate-300 flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              Wachten op antwoord van de worker… (max 1 minuut)
            </p>
          )}
          {checkMsg && <p className="text-sm text-slate-700 dark:text-slate-300 break-words">{checkMsg}</p>}

          <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-2">
            <h3 className="font-medium text-slate-900 dark:text-white">Eenmalige instelling (in Google Cloud en Colab)</h3>
            <ol className="list-decimal list-inside space-y-1 text-sm text-slate-700 dark:text-slate-300">
              {CHECKLIST.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              Je token komt nooit in deze website.
            </p>
          </section>

          <h3 className="font-medium text-slate-900 dark:text-white">Geplande en gepubliceerde uploads</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Privé-uploads zet je zelf op openbaar in YouTube Studio, tot Google de API-audit heeft goedgekeurd.
          </p>
          {uploads !== null && uploads.length === 0 && (
            <p className="text-sm text-slate-500 dark:text-slate-400">Nog geen uploads gevonden.</p>
          )}
          <ul className="space-y-2">
            {(uploads ?? []).map((u) => {
              const st = uploadStatusBadge(u.status);
              return (
                <li
                  key={u.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 shadow-sm space-y-1"
                >
                  <div className="flex flex-wrap items-center gap-2 justify-between">
                    <p className="text-sm font-medium text-slate-900 dark:text-white break-words">
                      {u.title || '(geen titel)'}
                    </p>
                    <span className={`text-xs font-medium rounded-full px-2 py-0.5 ${st.cls}`}>{st.label}</span>
                  </div>
                  {u.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-400 break-words">{u.description}</p>
                  )}
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Publicatetijd: {formatDateTime(u.publish_at)}
                    {u.youtube_video_id ? ` · video ${u.youtube_video_id}` : ''}
                  </p>
                  {u.error && <p className="text-xs text-red-700 dark:text-red-300 break-words">{u.error}</p>}
                </li>
              );
            })}
          </ul>
          {uploads === null && !error && (
            <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin" />
              Laden…
            </div>
          )}
        </>
      )}
    </div>
  );
}
