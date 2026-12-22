import { FormEvent, useEffect, useState } from 'react';
import { SupabaseClient } from '@supabase/supabase-js';
import {
  CharacterRow,
  EpisodeRow,
  LocationRow,
  SeriesRow,
  ShotRow,
  WorkerRunRow,
} from '@/lib/types';
import { deleteStorageByPublicUrls, formatDateTimeNl, uploadUserAsset } from '@/lib/media';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Loader2,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Upload,
} from 'lucide-react';

interface Props {
  supabase: SupabaseClient;
  userId: string;
  characters: CharacterRow[];
  locations: LocationRow[];
  series: SeriesRow | null;
  testEpisode: EpisodeRow | null;
  testShots: ShotRow[];
  workerRuns: WorkerRunRow[];
  onRefresh: () => Promise<void>;
  onOpenEpisodes: () => void;
}

export default function SeriesTab({
  supabase,
  userId,
  characters,
  locations,
  series,
  testEpisode,
  testShots,
  workerRuns,
  onRefresh,
  onOpenEpisodes,
}: Props) {
  const [title, setTitle] = useState(series?.title ?? 'Mijn AI-Serie');
  const [storyIdea, setStoryIdea] = useState(series?.story_idea ?? '');
  const [genre, setGenre] = useState(series?.genre ?? '');
  const [visualStyle, setVisualStyle] = useState(series?.visual_style ?? '');
  const [language, setLanguage] = useState(series?.language ?? 'Engels');
  const [episodeCount, setEpisodeCount] = useState(series?.episode_count ?? 10);
  const [maxPerDay, setMaxPerDay] = useState(series?.max_per_day ?? 2);
  const [bufferTarget, setBufferTarget] = useState(series?.buffer_target ?? 4);
  const [musicUrl, setMusicUrl] = useState<string | null>(series?.music_url ?? null);

  const [busy, setBusy] = useState(false);
  const [uploadingMusic, setUploadingMusic] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (series) {
      setTitle(series.title);
      setStoryIdea(series.story_idea);
      setGenre(series.genre);
      setVisualStyle(series.visual_style);
      setLanguage(series.language);
      setEpisodeCount(series.episode_count);
      setMaxPerDay(series.max_per_day);
      setBufferTarget(series.buffer_target);
      setMusicUrl(series.music_url);
    }
  }, [series]);

  const readyChars = characters.filter(
    (c) => c.is_locked && c.reference_image_url && c.voice_sample_url,
  );
  const readyLocs = locations.filter(
    (l) => l.status === 'ready' && l.reference_image_url,
  );
  const canStartTest = readyChars.length >= 1 && readyLocs.length >= 1;
  const testStatus = series?.test_status ?? 'not_started';
  const testApproved = testStatus === 'approved';

  async function ensureSeriesRow(): Promise<SeriesRow> {
    if (series) return series;
    const { data, error: insErr } = await supabase
      .from('series')
      .insert({
        user_id: userId,
        title: title.trim() || 'Mijn AI-Serie',
        story_idea: storyIdea.trim(),
        genre: genre.trim(),
        visual_style: visualStyle.trim(),
        language: language.trim() || 'Engels',
        episode_count: Math.min(100, Math.max(1, Number(episodeCount) || 10)),
        target_seconds_min: 60,
        target_seconds_max: 75,
        max_per_day: Math.min(2, Math.max(1, Number(maxPerDay) || 2)),
        buffer_target: Math.min(10, Math.max(1, Number(bufferTarget) || 4)),
        music_url: musicUrl,
        is_paused: true,
        test_status: 'not_started',
      })
      .select()
      .single();
    if (insErr || !data) throw new Error(insErr?.message || 'Kon serie niet opslaan.');
    return data as SeriesRow;
  }

  async function saveSeriesSettings(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const existing = await ensureSeriesRow();
      const { error: upErr } = await supabase
        .from('series')
        .update({
          title: title.trim() || 'Mijn AI-Serie',
          story_idea: storyIdea.trim(),
          genre: genre.trim(),
          visual_style: visualStyle.trim(),
          language: language.trim() || 'Engels',
          episode_count: Math.min(100, Math.max(1, Number(episodeCount) || 10)),
          max_per_day: Math.min(2, Math.max(1, Number(maxPerDay) || 2)),
          buffer_target: Math.min(10, Math.max(1, Number(bufferTarget) || 4)),
          music_url: musicUrl,
        })
        .eq('id', existing.id);
      if (upErr) throw upErr;
      setMessage('Serie-instellingen opgeslagen.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Opslaan mislukt.');
    }
    setBusy(false);
  }

  async function togglePause() {
    if (!series) return;
    setBusy(true);
    setError(null);
    const nextPaused = !series.is_paused;
    const { error: upErr } = await supabase
      .from('series')
      .update({ is_paused: nextPaused })
      .eq('id', series.id);
    setBusy(false);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setMessage(nextPaused ? 'Serie gepauzeerd.' : 'Serie op actief gezet (wacht nog op Stap 3/4 en testgoedkeuring).');
    await onRefresh();
  }

  async function handleMusicUpload(file: File | undefined) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      setError('Muziekbestand mag maximaal 20 MB zijn.');
      return;
    }
    setUploadingMusic(true);
    setError(null);
    try {
      const ext = file.name.split('.').pop() || 'mp3';
      const url = await uploadUserAsset(
        supabase,
        userId,
        'videos',
        'music',
        file,
        ext,
        file.type || 'audio/mpeg',
      );
      setMusicUrl(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Muziek uploaden mislukt.');
    }
    setUploadingMusic(false);
  }

  async function startThreeTestShots() {
    if (!canStartTest) {
      setError('Zorg eerst voor minimaal 1 vergrendeld personage met stemfragment en 1 gereed referentiebeeld bij Locaties.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const s = await ensureSeriesRow();

      // Verwijder eerdere testronde om schoon opnieuw te starten
      if (testEpisode) {
        await supabase.from('episodes').delete().eq('id', testEpisode.id);
      }

      const { data: ep, error: epErr } = await supabase
        .from('episodes')
        .insert({
          user_id: userId,
          series_id: s.id,
          episode_number: 0,
          is_test: true,
          title: 'Testronde · 3 testshots',
          summary: 'Verplichte technische proef met vaste personages, locatie, QC en ondertiteling.',
          status: 'queued',
        })
        .select()
        .single();
      if (epErr || !ep) throw new Error(epErr?.message || 'Test-aflevering aanmaken mislukt.');

      const c1 = readyChars[0];
      const c2 = readyChars[1] ?? readyChars[0];
      const loc = readyLocs[0];
      const isNl = (language || 'Engels').toLowerCase().includes('neder');

      const lines = isNl
        ? [
            'We hebben nog maar één kans voordat de klok twaalf slaat.',
            'Hoor je dat? Iemand staat buiten bij het raam.',
            'Blijf hier, ik ga nu meteen kijken wat er aan de hand is.',
          ]
        : [
            'We only have one chance before midnight catches up with us.',
            'Wait, did you hear footsteps right outside the window?',
            'Stay right here, I am going to check the hallway now.',
          ];

      const baseSeed = Math.floor(10000 + Math.random() * 80000);
      const testShotPayloads = [
        {
          user_id: userId,
          episode_id: ep.id,
          sort_order: 1,
          seconds: 5,
          speaker_character_id: c1.id,
          speaker_name: c1.name,
          character_ids: c1.id === c2.id ? [c1.id] : [c1.id, c2.id],
          location_id: loc.id,
          location_name: loc.name,
          action: `${c1.name} looks intently and speaks clearly while gesturing gently`,
          camera: 'Medium shot, subtle cinematic push-in',
          dialogue: lines[0],
          seed: baseSeed + 1,
          status: 'pending',
        },
        {
          user_id: userId,
          episode_id: ep.id,
          sort_order: 2,
          seconds: 5,
          speaker_character_id: c2.id,
          speaker_name: c2.name,
          character_ids: [c2.id],
          location_id: loc.id,
          location_name: loc.name,
          action: `${c2.name} turns toward the window with a tense expression and speaks`,
          camera: 'Close-up portrait, shallow depth of field',
          dialogue: lines[1],
          seed: baseSeed + 2,
          status: 'pending',
        },
        {
          user_id: userId,
          episode_id: ep.id,
          sort_order: 3,
          seconds: 5,
          speaker_character_id: c1.id,
          speaker_name: c1.name,
          character_ids: [c1.id],
          location_id: loc.id,
          location_name: loc.name,
          action: `${c1.name} takes a step forward toward the door and speaks firmly`,
          camera: 'Over-the-shoulder tracking shot',
          dialogue: lines[2],
          seed: baseSeed + 3,
          status: 'pending',
        },
      ];

      const { error: shErr } = await supabase.from('shots').insert(testShotPayloads);
      if (shErr) throw shErr;

      const { error: sUpErr } = await supabase
        .from('series')
        .update({ test_status: 'queued', test_error: null, is_paused: true })
        .eq('id', s.id);
      if (sUpErr) throw sUpErr;

      setMessage('3 testshots staan klaar voor de GitHub-worker! Start de workflow handmatig in GitHub Actions (of wacht tot de 30-minuten run).');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Testshots starten mislukt.');
    }
    setBusy(false);
  }

  async function approveTest() {
    if (!series) return;
    setBusy(true);
    setError(null);
    try {
      await deleteStorageByPublicUrls(
        supabase,
        testShots.map((s) => s.video_url),
      );
      if (testEpisode) {
        await supabase.from('shots').update({ video_url: null }).eq('episode_id', testEpisode.id);
        await supabase.from('episodes').update({ status: 'ready' }).eq('id', testEpisode.id);
      }
      const { error: upErr } = await supabase
        .from('series')
        .update({ test_status: 'approved', test_error: null })
        .eq('id', series.id);
      if (upErr) throw upErr;
      setMessage('Test goedgekeurd! De serie is ontgrendeld en losse testshot-video’s zijn opgeschoond.');
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Goedkeuren mislukt.');
    }
    setBusy(false);
  }

  const doneShotsCount = testShots.filter((s) => s.status === 'approved').length;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Serie &amp; Verplichte 3-shot Test</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          De serie blijft geblokkeerd totdat je eerst 3 testshots met jouw echte personages hebt laten maken en goedgekeurd.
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

      {/* STAP 2 TESTGATE */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-emerald-600" />
              Stap 2: Test met 3 testshots
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Status: {testStatus}
              {testShots.length > 0 ? ` · ${doneShotsCount}/${testShots.length} shots goedgekeurd` : ''}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {testEpisode && (
              <button
                type="button"
                onClick={onOpenEpisodes}
                className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium px-3.5 py-2"
              >
                Bekijk testshots in Afleveringen
              </button>
            )}
            <button
              type="button"
              disabled={busy || !canStartTest}
              onClick={startThreeTestShots}
              className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-4 py-2 inline-flex items-center gap-2 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
              {testStatus === 'not_started' ? '3 testshots starten' : 'Opnieuw 3 testshots starten'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm pt-2 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <CheckCircle2
              className={`h-4 w-4 shrink-0 ${readyChars.length >= 1 ? 'text-emerald-600' : 'text-slate-300 dark:text-slate-600'}`}
            />
            <span className={readyChars.length >= 1 ? 'text-slate-800 dark:text-slate-200' : 'text-slate-500'}>
              Vergrendelde personages met stemfragment: <strong className="font-mono tabular-nums">{readyChars.length}</strong> (min. 1)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <CheckCircle2
              className={`h-4 w-4 shrink-0 ${readyLocs.length >= 1 ? 'text-emerald-600' : 'text-slate-300 dark:text-slate-600'}`}
            />
            <span className={readyLocs.length >= 1 ? 'text-slate-800 dark:text-slate-200' : 'text-slate-500'}>
              Locaties met gereed referentiebeeld: <strong className="font-mono tabular-nums">{readyLocs.length}</strong> (min. 1)
            </span>
          </div>
        </div>

        {series?.test_error && (
          <p className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
            {series.test_error}
          </p>
        )}

        {testStatus === 'ready_for_review' && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-emerald-900 dark:text-emerald-200">
              De 3 testshots zijn verwerkt. Controleer ze onder <strong>Afleveringen</strong> en keur de test goed om de serie te ontgrendelen.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={approveTest}
              className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-4 py-2 shrink-0"
            >
              Test goedkeuren (serie ontgrendelen)
            </button>
          </div>
        )}

        {testApproved && (
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-400">
            Test goedgekeurd. Klaar voor Stap 3 (één volledige aflevering) en Stap 4 (automatische serie).
          </p>
        )}

        {workerRuns.length > 0 && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Laatste worker-activiteit</p>
            {workerRuns.slice(0, 3).map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span>
                  <span className="font-mono">{r.task_type}</span> · {r.status} · {r.message}
                </span>
                <span className="font-mono tabular-nums text-slate-400">{formatDateTimeNl(r.started_at)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SERIE-INSTELLINGEN */}
      <form
        onSubmit={saveSeriesSettings}
        className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-0.5">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              {!testApproved && <Lock className="h-4 w-4 text-amber-600" />}
              Serie-instellingen
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {testApproved
                ? 'Ontgrendeld. Volledige afleveringen (Stap 3) en dagelijkse serieruns (Stap 4) worden hierna toegevoegd.'
                : 'Geblokkeerd totdat de 3 testshots zijn goedgekeurd. Je kunt je serie-idee alvast opslaan.'}
            </p>
          </div>

          {series && (
            <button
              type="button"
              disabled={busy || !testApproved}
              onClick={togglePause}
              className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 px-4 py-2 text-sm font-medium inline-flex items-center gap-2 disabled:opacity-40"
            >
              {series.is_paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
              {series.is_paused ? 'Gepauzeerd (hervatten)' : 'Actief (pauzeren)'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Serietitel</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Genre</span>
            <input
              type="text"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              placeholder="Bijv. Mysterie, romantisch drama, thriller"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Visuele stijl</span>
            <input
              type="text"
              value={visualStyle}
              onChange={(e) => setVisualStyle(e.target.value)}
              placeholder="Bijv. 35mm cinematic realism, warm tungsten lights, shallow depth of field"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Taal van de serie</span>
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
            >
              <option value="Engels">Engels (standaard)</option>
              <option value="Nederlands">Nederlands</option>
            </select>
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Verhaalidee</span>
          <textarea
            rows={3}
            value={storyIdea}
            onChange={(e) => setStoryIdea(e.target.value)}
            placeholder="Beschrijf het doorlopende verhaal, conflict en de vaste personages…"
            className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm"
          />
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Aantal afleveringen (1–100)</span>
            <input
              type="number"
              min={1}
              max={100}
              value={episodeCount}
              onChange={(e) => setEpisodeCount(Number(e.target.value))}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-mono tabular-nums"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Maximaal per dag (max 2)</span>
            <input
              type="number"
              min={1}
              max={2}
              value={maxPerDay}
              onChange={(e) => setMaxPerDay(Number(e.target.value))}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-mono tabular-nums"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Voorraad (standaard 4)</span>
            <input
              type="number"
              min={1}
              max={10}
              value={bufferTarget}
              onChange={(e) => setBufferTarget(Number(e.target.value))}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm font-mono tabular-nums"
            />
          </label>
        </div>

        <div className="space-y-2">
          <span className="text-sm font-medium text-slate-700 dark:text-slate-300 block">
            Achtergrondmuziek (optioneel, max 20 MB)
          </span>
          {musicUrl ? (
            <div className="space-y-2">
              <audio controls src={musicUrl} className="w-full h-10" />
              <button
                type="button"
                onClick={() => setMusicUrl(null)}
                className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline"
              >
                Muziekbestand verwijderen
              </button>
            </div>
          ) : (
            <label className="min-h-[44px] rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 px-4 py-3 inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400 cursor-pointer hover:border-emerald-600">
              {uploadingMusic ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              <span>Muziekbestand uploaden (MP3/WAV)</span>
              <input
                type="file"
                accept="audio/*"
                className="sr-only"
                disabled={uploadingMusic}
                onChange={(e) => {
                  handleMusicUpload(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          )}
        </div>

        <button
          type="submit"
          disabled={busy || uploadingMusic}
          className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 text-sm font-semibold px-5 py-2.5 inline-flex items-center gap-2 disabled:opacity-50"
        >
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}
          Serie-instellingen opslaan
        </button>
      </form>
    </div>
  );
}
