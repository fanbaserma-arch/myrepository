import { useState } from 'react';
import { SupabaseClient } from '@supabase/supabase-js';
import { EpisodeRow, EpisodeStatus, ShotRow, ShotStatus } from '@/lib/types';
import { deleteStorageByPublicUrls, formatBytesNl, formatDateTimeNl } from '@/lib/media';
import { AlertTriangle, CheckCircle2, Download, Film, Loader2, RefreshCw } from 'lucide-react';

interface Props {
  supabase: SupabaseClient;
  episodes: EpisodeRow[];
  shotsByEpisode: Record<string, ShotRow[]>;
  onRefresh: () => Promise<void>;
}

function episodeStatusText(status: EpisodeStatus): string {
  const map: Record<EpisodeStatus, string> = {
    draft: 'Concept',
    scripting: 'Draaiboek maken',
    queued: 'In wachtrij voor worker',
    generating_shots: 'Shots worden gemaakt',
    ready_for_review: 'Klaar voor controle',
    mounting: 'Wordt gemonteerd',
    ready: 'Klaar om te posten',
    posted: 'Gepost (opgeschoond)',
    paused: 'Gepauzeerd',
    error: 'Fout opgetreden',
  };
  return map[status] ?? status;
}

function shotStatusText(status: ShotStatus): { text: string; tone: string } {
  switch (status) {
    case 'approved':
      return { text: 'Goedgekeurd', tone: 'text-emerald-700 dark:text-emerald-400' };
    case 'manual_review':
      return { text: 'Handmatig bekijken (3x afgekeurd)', tone: 'text-amber-700 dark:text-amber-400' };
    case 'rejected':
      return { text: 'Afgekeurd (wacht op nieuwe poging)', tone: 'text-amber-700 dark:text-amber-400' };
    case 'submitted':
    case 'polling':
      return { text: 'Agnes rendert video…', tone: 'text-sky-700 dark:text-sky-400' };
    case 'checking':
      return { text: 'Kwaliteitscontrole loopt…', tone: 'text-sky-700 dark:text-sky-400' };
    case 'error':
      return { text: 'Fout', tone: 'text-red-700 dark:text-red-400' };
    default:
      return { text: 'Wacht op worker', tone: 'text-slate-600 dark:text-slate-400' };
  }
}

export default function EpisodesTab({ supabase, episodes, shotsByEpisode, onRefresh }: Props) {
  const [dialogueEdits, setDialogueEdits] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function retryShot(ep: EpisodeRow, shot: ShotRow) {
    const newDialogue = (dialogueEdits[shot.id] ?? shot.dialogue).trim();
    setBusyId(shot.id);
    setError(null);
    setMessage(null);

    const newSeed = Math.floor(10000 + Math.random() * 80000);
    const { error: shErr } = await supabase
      .from('shots')
      .update({
        dialogue: newDialogue,
        status: 'pending',
        attempts: 0,
        seed: newSeed,
        agnes_video_id: null,
        video_url: null,
        qc_result: {},
        error_message: null,
      })
      .eq('id', shot.id);

    if (shErr) {
      setBusyId(null);
      setError(shErr.message);
      return;
    }

    await supabase
      .from('episodes')
      .update({ status: 'queued', error_message: null })
      .eq('id', ep.id);

    setBusyId(null);
    setMessage(`Shot ${shot.sort_order} staat klaar voor hergeneratie met nieuwe seed.`);
    await onRefresh();
  }

  async function markPosted(ep: EpisodeRow) {
    setBusyId(ep.id);
    setError(null);
    setMessage(null);
    try {
      const epShots = shotsByEpisode[ep.id] || [];
      const urlsToDelete = [
        ep.video_url,
        ...epShots.map((s) => s.video_url),
        ...epShots.map((s) => s.qc_result?.thumb_url),
      ];
      await deleteStorageByPublicUrls(supabase, urlsToDelete);

      await supabase
        .from('shots')
        .update({ video_url: null })
        .eq('episode_id', ep.id);

      const { error: epErr } = await supabase
        .from('episodes')
        .update({
          status: 'posted',
          video_url: null,
          file_size_bytes: null,
          posted_at: new Date().toISOString(),
        })
        .eq('id', ep.id);

      if (epErr) throw epErr;
      setMessage(`"${ep.title}" gemarkeerd als gepost en videobestanden uit Supabase opgeschoond.`);
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Opschonen mislukt.');
    }
    setBusyId(null);
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Afleveringen &amp; Testshots</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Bekijk gemonteerde video’s en losse shots, pas per shot de gesproken tekst aan of start een shot opnieuw.
        </p>
      </div>

      {message && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
          {message}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-200 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {episodes.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
          <Film className="h-8 w-8 mx-auto text-slate-400" />
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Nog geen testshots of afleveringen. Ga naar het tabblad <strong>Serie</strong> en start eerst de 3 testshots.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {episodes.map((ep) => {
            const epShots = shotsByEpisode[ep.id] || [];
            return (
              <article
                key={ep.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                  <div className="space-y-1">
                    <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                      {ep.is_test ? ep.title : `Aflevering ${ep.episode_number}: ${ep.title}`}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {episodeStatusText(ep.status)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">{epShots.length} shots</span>
                      {ep.file_size_bytes && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{formatBytesNl(ep.file_size_bytes)}</span>
                        </>
                      )}
                      {ep.posted_at && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Gepost op {formatDateTimeNl(ep.posted_at)}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {ep.video_url && (
                      <a
                        href={ep.video_url}
                        download
                        target="_blank"
                        rel="noreferrer"
                        className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold px-4 py-2 inline-flex items-center gap-2"
                      >
                        <Download className="h-4 w-4" />
                        Download
                      </a>
                    )}
                    {ep.status !== 'posted' && (ep.video_url || ep.status === 'ready' || ep.status === 'ready_for_review') && (
                      <button
                        type="button"
                        disabled={busyId === ep.id}
                        onClick={() => markPosted(ep)}
                        className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-4 py-2 inline-flex items-center gap-2 disabled:opacity-50"
                      >
                        {busyId === ep.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                        Gepost (opslag opschonen)
                      </button>
                    )}
                  </div>
                </div>

                {ep.error_message && (
                  <p className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-sm text-red-700 dark:text-red-300">
                    {ep.error_message}
                  </p>
                )}

                {ep.video_url && (
                  <div className="max-w-xs">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">Gemonteerde video (9:16)</p>
                    <video
                      controls
                      playsInline
                      src={ep.video_url}
                      className="w-full rounded-xl bg-black aspect-[9/16]"
                    />
                  </div>
                )}

                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {epShots.map((shot) => {
                    const st = shotStatusText(shot.status);
                    const editedText = dialogueEdits[shot.id] ?? shot.dialogue;
                    return (
                      <div key={shot.id} className="py-4 first:pt-0 last:pb-0 grid grid-cols-1 md:grid-cols-[160px_1fr] gap-4">
                        <div>
                          {shot.video_url ? (
                            <video
                              controls
                              playsInline
                              src={shot.video_url}
                              className="w-full max-w-[180px] rounded-xl bg-black aspect-[9/16]"
                            />
                          ) : shot.qc_result?.thumb_url ? (
                            <img
                              src={shot.qc_result.thumb_url}
                              alt={`Shot ${shot.sort_order}`}
                              referrerPolicy="no-referrer"
                              className="w-full max-w-[180px] rounded-xl object-cover aspect-[9/16] bg-slate-100 dark:bg-slate-800"
                            />
                          ) : (
                            <div className="w-full max-w-[180px] aspect-[9/16] rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-xs text-slate-400 text-center px-3">
                              Nog geen video
                            </div>
                          )}
                        </div>

                        <div className="space-y-3 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-sm font-semibold text-slate-900 dark:text-white">
                              Shot {shot.sort_order} · {shot.speaker_name || 'Spreker'} ·{' '}
                              <span className="font-mono tabular-nums font-normal text-slate-500">
                                {shot.seconds}s
                              </span>
                            </div>
                            <span className={`text-xs font-medium ${st.tone}`}>
                              {st.text} · poging <span className="font-mono tabular-nums">{shot.attempts}/3</span>
                            </span>
                          </div>

                          <div className="text-xs text-slate-500 dark:text-slate-400 space-y-0.5">
                            {shot.location_name && <p>Locatie: {shot.location_name}</p>}
                            {shot.action && <p>Actie: {shot.action}</p>}
                            {shot.camera && <p>Camera: {shot.camera}</p>}
                            {shot.agnes_video_id && (
                              <p className="font-mono">Agnes video_id: {shot.agnes_video_id}</p>
                            )}
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={editedText}
                              onChange={(e) =>
                                setDialogueEdits({ ...dialogueEdits, [shot.id]: e.target.value })
                              }
                              aria-label={`Gesproken tekst shot ${shot.sort_order}`}
                              className="flex-1 min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
                            />
                            <button
                              type="button"
                              disabled={busyId === shot.id || ep.status === 'posted'}
                              onClick={() => retryShot(ep, shot)}
                              className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold px-4 py-2 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                            >
                              {busyId === shot.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="h-3.5 w-3.5" />
                              )}
                              Tekst opslaan &amp; opnieuw
                            </button>
                          </div>

                          {(shot.qc_result?.reason || shot.qc_result?.transcript || shot.error_message) && (
                            <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-xl px-3.5 py-2.5 space-y-1">
                              {shot.qc_result?.width && shot.qc_result?.height && (
                                <p className="font-mono tabular-nums">
                                  ffprobe: {shot.qc_result.width}x{shot.qc_result.height} ·{' '}
                                  {shot.qc_result.duration?.toFixed(1)}s
                                </p>
                              )}
                              {shot.qc_result?.vision_reason && (
                                <p>Visuele controle: {shot.qc_result.vision_reason}</p>
                              )}
                              {shot.qc_result?.transcript && (
                                <p>
                                  Whisper verstaan: “{shot.qc_result.transcript}”
                                  {typeof shot.qc_result.word_match_ratio === 'number' && (
                                    <span className="font-mono tabular-nums">
                                      {' '}({Math.round(shot.qc_result.word_match_ratio * 100)}% overeenkomst)
                                    </span>
                                  )}
                                </p>
                              )}
                              {shot.qc_result?.reason && <p>Uitslag: {shot.qc_result.reason}</p>}
                              {shot.error_message && (
                                <p className="text-red-600 dark:text-red-400">{shot.error_message}</p>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
