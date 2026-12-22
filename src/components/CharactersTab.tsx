import { FormEvent, useState } from 'react';
import { SupabaseClient } from '@supabase/supabase-js';
import { CharacterRow, CharacterStatus } from '@/lib/types';
import {
  compressImageToJpeg,
  deleteStorageByPublicUrls,
  measureAudioDuration,
  uploadUserAsset,
} from '@/lib/media';
import {
  AlertTriangle,
  Check,
  Image as ImageIcon,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  User,
  Volume2,
} from 'lucide-react';

interface Props {
  supabase: SupabaseClient;
  userId: string;
  characters: CharacterRow[];
  onRefresh: () => Promise<void>;
}

interface DraftChar {
  id: string | null;
  name: string;
  role: string;
  age: string;
  appearance: string;
  fixed_clothing: string;
  personality: string;
  mannerisms: string;
  photo_urls: string[];
  voice_sample_url: string | null;
  voice_sample_duration: number | null;
  voice_description: string;
  is_fictional_confirmed: boolean;
}

const EMPTY_DRAFT: DraftChar = {
  id: null,
  name: '',
  role: '',
  age: '',
  appearance: '',
  fixed_clothing: '',
  personality: '',
  mannerisms: '',
  photo_urls: [],
  voice_sample_url: null,
  voice_sample_duration: null,
  voice_description: '',
  is_fictional_confirmed: false,
};

function charStatusText(status: CharacterStatus): { text: string; tone: string } {
  switch (status) {
    case 'locked':
      return { text: 'Goedgekeurd en vergrendeld', tone: 'text-emerald-700 dark:text-emerald-400' };
    case 'ref_ready':
      return { text: 'Referentiebeeld klaar voor keuring', tone: 'text-sky-700 dark:text-sky-400' };
    case 'ref_requested':
      return { text: 'Wacht op worker voor referentiebeeld', tone: 'text-amber-700 dark:text-amber-400' };
    case 'ref_generating':
      return { text: 'Worker maakt referentiebeeld…', tone: 'text-amber-700 dark:text-amber-400' };
    case 'error':
      return { text: 'Fout bij aanmaken', tone: 'text-red-700 dark:text-red-400' };
    default:
      return { text: 'Concept', tone: 'text-slate-600 dark:text-slate-400' };
  }
}

export default function CharactersTab({ supabase, userId, characters, onRefresh }: Props) {
  const [editing, setEditing] = useState<DraftChar | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingAudio, setUploadingAudio] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function startNew() {
    setError(null);
    setMessage(null);
    setEditing({ ...EMPTY_DRAFT });
  }

  function startEdit(c: CharacterRow) {
    setError(null);
    setMessage(null);
    setEditing({
      id: c.id,
      name: c.name,
      role: c.role,
      age: c.age,
      appearance: c.appearance,
      fixed_clothing: c.fixed_clothing,
      personality: c.personality,
      mannerisms: c.mannerisms,
      photo_urls: Array.isArray(c.photo_urls) ? c.photo_urls : [],
      voice_sample_url: c.voice_sample_url,
      voice_sample_duration: c.voice_sample_duration,
      voice_description: c.voice_description,
      is_fictional_confirmed: c.is_fictional_confirmed,
    });
  }

  async function handlePhotoUpload(files: FileList | null) {
    if (!files || !editing) return;
    const remaining = 3 - editing.photo_urls.length;
    if (remaining <= 0) {
      setError('Maximaal 3 foto’s per personage.');
      return;
    }
    setUploadingPhoto(true);
    setError(null);
    try {
      const added: string[] = [];
      for (const file of Array.from(files).slice(0, remaining)) {
        const blob = await compressImageToJpeg(file, 1024);
        const url = await uploadUserAsset(supabase, userId, 'refs', 'characters/photos', blob, 'jpg', 'image/jpeg');
        added.push(url);
      }
      setEditing({ ...editing, photo_urls: [...editing.photo_urls, ...added] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Foto uploaden mislukt.');
    }
    setUploadingPhoto(false);
  }

  async function handleAudioUpload(file: File | undefined) {
    if (!file || !editing) return;
    if (file.size > 10 * 1024 * 1024) {
      setError('Stemfragment is te groot (maximaal 10 MB).');
      return;
    }
    setUploadingAudio(true);
    setError(null);
    try {
      const dur = await measureAudioDuration(file);
      if (dur < 4 || dur > 10) {
        setError(`Stemfragment duurt ${dur} s. Dit moet tussen 4 en 10 seconden liggen.`);
        setUploadingAudio(false);
        return;
      }
      const ext = file.name.split('.').pop() || 'mp3';
      const mime = file.type || 'audio/mpeg';
      const url = await uploadUserAsset(supabase, userId, 'refs', 'characters/audio', file, ext, mime);
      setEditing({ ...editing, voice_sample_url: url, voice_sample_duration: dur });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Audio uploaden mislukt.');
    }
    setUploadingAudio(false);
  }

  async function saveCharacter(e: FormEvent, requestRef: boolean) {
    e.preventDefault();
    if (!editing) return;
    if (!editing.name.trim()) {
      setError('Vul een naam in.');
      return;
    }
    if (!editing.is_fictional_confirmed) {
      setError('Bevestig dat dit alleen een verzonnen of AI-personage is.');
      return;
    }
    if (requestRef && editing.photo_urls.length === 0) {
      setError('Upload eerst 1 tot 3 foto’s voordat je een referentiebeeld laat maken.');
      return;
    }
    if (requestRef && (!editing.appearance.trim() || !editing.fixed_clothing.trim())) {
      setError('Vul uiterlijk en vaste kleding in zodat de worker een strak referentiebeeld kan maken.');
      return;
    }

    setBusy(true);
    setError(null);
    setMessage(null);

    const payload = {
      user_id: userId,
      name: editing.name.trim(),
      role: editing.role.trim(),
      age: editing.age.trim(),
      appearance: editing.appearance.trim(),
      fixed_clothing: editing.fixed_clothing.trim(),
      personality: editing.personality.trim(),
      mannerisms: editing.mannerisms.trim(),
      photo_urls: editing.photo_urls,
      voice_sample_url: editing.voice_sample_url,
      voice_sample_duration: editing.voice_sample_duration,
      voice_description: editing.voice_description.trim(),
      is_fictional_confirmed: editing.is_fictional_confirmed,
      status: requestRef ? 'ref_requested' : 'draft',
      error_message: null,
    };

    const res = editing.id
      ? await supabase.from('characters').update(payload).eq('id', editing.id)
      : await supabase.from('characters').insert(payload);

    setBusy(false);
    if (res.error) {
      setError(res.error.message);
      return;
    }
    setEditing(null);
    setMessage(
      requestRef
        ? 'Opgeslagen en referentiebeeld aangevraagd. Start de GitHub-worker (of wacht max 30 min) om het beeld te maken.'
        : 'Personage opgeslagen als concept.',
    );
    await onRefresh();
  }

  async function requestRefOnly(c: CharacterRow) {
    if (!c.photo_urls || c.photo_urls.length === 0) {
      setError('Upload eerst minimaal 1 foto bij dit personage.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error: upErr } = await supabase
      .from('characters')
      .update({ status: 'ref_requested', error_message: null })
      .eq('id', c.id);
    setBusy(false);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setMessage(`Referentiebeeld opnieuw aangevraagd voor ${c.name}.`);
    await onRefresh();
  }

  async function approveAndLock(c: CharacterRow) {
    if (!c.reference_image_url) return;
    setBusy(true);
    setError(null);
    const { error: upErr } = await supabase
      .from('characters')
      .update({ is_locked: true, status: 'locked' })
      .eq('id', c.id);
    setBusy(false);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setMessage(`${c.name} is goedgekeurd en vergrendeld.`);
    await onRefresh();
  }

  async function deleteCharacter(c: CharacterRow) {
    setBusy(true);
    setError(null);
    try {
      await deleteStorageByPublicUrls(supabase, [
        ...(c.photo_urls || []),
        c.voice_sample_url,
        c.reference_image_url,
      ]);
      const { error: delErr } = await supabase.from('characters').delete().eq('id', c.id);
      if (delErr) throw delErr;
      setMessage(`${c.name} verwijderd.`);
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Verwijderen mislukt.');
    }
    setBusy(false);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Personages</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Eenmalig instellen. Na goedkeuring wordt het schone referentiebeeld vergrendeld voor elke aflevering.
          </p>
        </div>
        {!editing && (
          <button
            type="button"
            onClick={startNew}
            className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-4 py-2 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Nieuw personage
          </button>
        )}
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

      {editing && (
        <form
          onSubmit={(e) => saveCharacter(e, false)}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              {editing.id ? 'Personage bewerken' : 'Nieuw personage toevoegen'}
            </h3>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="min-h-[40px] px-3 text-sm text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
            >
              Annuleren
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Naam</span>
              <input
                type="text"
                required
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="Bijv. Maya"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Rol</span>
              <input
                type="text"
                value={editing.role}
                onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                placeholder="Bijv. Hoofdpersoon, detective"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Leeftijd</span>
              <input
                type="text"
                value={editing.age}
                onChange={(e) => setEditing({ ...editing, age: e.target.value })}
                placeholder="Bijv. 26 jaar"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Uiterlijk (wordt in elk shot herhaald)
              </span>
              <textarea
                rows={3}
                value={editing.appearance}
                onChange={(e) => setEditing({ ...editing, appearance: e.target.value })}
                placeholder="Bijv. 26-year-old woman, warm olive skin, shoulder-length wavy dark brown hair, hazel eyes, subtle freckles"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Vaste kleding (wordt in elk shot herhaald)
              </span>
              <textarea
                rows={3}
                value={editing.fixed_clothing}
                onChange={(e) => setEditing({ ...editing, fixed_clothing: e.target.value })}
                placeholder="Bijv. dark olive trench coat over a cream ribbed turtleneck sweater and silver hoop earrings"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Persoonlijkheid</span>
              <textarea
                rows={2}
                value={editing.personality}
                onChange={(e) => setEditing({ ...editing, personality: e.target.value })}
                placeholder="Bijv. scherpzinnig, warm maar wantrouwig"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Vaste maniertjes</span>
              <textarea
                rows={2}
                value={editing.mannerisms}
                onChange={(e) => setEditing({ ...editing, mannerisms: e.target.value })}
                placeholder="Bijv. strijkt haar achter één oor als ze nadenkt, houdt koffiekop met twee handen vast"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Foto’s (1 tot 3, max 1024px)
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {editing.photo_urls.length}/3
                </span>
              </div>

              <div className="flex flex-wrap gap-3">
                {editing.photo_urls.map((url, idx) => (
                  <div key={url} className="relative w-24 h-24 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <img
                      src={url}
                      alt={`${editing.name || 'Personage'} foto ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditing({
                          ...editing,
                          photo_urls: editing.photo_urls.filter((_, i) => i !== idx),
                        })
                      }
                      aria-label="Foto verwijderen"
                      className="absolute top-1 right-1 min-h-[28px] min-w-[28px] rounded-lg bg-slate-900/75 text-white flex items-center justify-center hover:bg-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}

                {editing.photo_urls.length < 3 && (
                  <label className="w-24 h-24 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 flex flex-col items-center justify-center gap-1 text-xs text-slate-600 dark:text-slate-400 cursor-pointer hover:border-emerald-600 hover:text-emerald-600">
                    {uploadingPhoto ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
                    <span>Foto</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      className="sr-only"
                      disabled={uploadingPhoto}
                      onChange={(e) => {
                        handlePhotoUpload(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                )}
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Stemfragment (4 tot 10 seconden)
                </span>
                {editing.voice_sample_duration != null && (
                  <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {editing.voice_sample_duration} s
                  </span>
                )}
              </div>

              {editing.voice_sample_url ? (
                <div className="space-y-2">
                  <audio controls src={editing.voice_sample_url} className="w-full h-10" />
                  <button
                    type="button"
                    onClick={() => setEditing({ ...editing, voice_sample_url: null, voice_sample_duration: null })}
                    className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline"
                  >
                    Stemfragment verwijderen
                  </button>
                </div>
              ) : (
                <label className="min-h-[44px] rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 px-4 py-3 flex items-center justify-center gap-2 text-sm text-slate-600 dark:text-slate-400 cursor-pointer hover:border-emerald-600 hover:text-emerald-600">
                  {uploadingAudio ? <Loader2 className="h-4 w-4 animate-spin" /> : <Volume2 className="h-4 w-4" />}
                  <span>Kies audiobestand (MP3, WAV, M4A · 4–10 s)</span>
                  <input
                    type="file"
                    accept="audio/*"
                    className="sr-only"
                    disabled={uploadingAudio}
                    onChange={(e) => {
                      handleAudioUpload(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}

              <label className="block space-y-1">
                <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Stembeschrijving</span>
                <input
                  type="text"
                  value={editing.voice_description}
                  onChange={(e) => setEditing({ ...editing, voice_description: e.target.value })}
                  placeholder="Bijv. warme lage vrouwenstem, rustig tempo, Engels"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
                />
              </label>
            </div>
          </div>

          <label className="flex items-start gap-3 pt-2 cursor-pointer">
            <input
              type="checkbox"
              checked={editing.is_fictional_confirmed}
              onChange={(e) => setEditing({ ...editing, is_fictional_confirmed: e.target.checked })}
              className="mt-1 h-5 w-5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">
              Ik bevestig dat dit uitsluitend een verzonnen of AI-personage is (geen bestaande persoon of bekendheid).
            </span>
          </label>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="submit"
              disabled={busy || uploadingPhoto || uploadingAudio}
              className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-sm font-medium px-4 py-2 disabled:opacity-50"
            >
              Alleen concept opslaan
            </button>
            <button
              type="button"
              disabled={busy || uploadingPhoto || uploadingAudio}
              onClick={(e) => saveCharacter(e, true)}
              className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-5 py-2 inline-flex items-center gap-2 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Opslaan &amp; referentiebeeld laten maken
            </button>
          </div>
        </form>
      )}

      {characters.length === 0 && !editing ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
          <User className="h-8 w-8 mx-auto text-slate-400" />
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Nog geen personages. Voeg je vaste cast toe met 1 tot 3 foto’s en een stemfragment van 4 tot 10 seconden.
          </p>
          <button
            type="button"
            onClick={startNew}
            className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-4 py-2 inline-flex items-center gap-2"
          >
            <Plus className="h-4 w-4" />
            Eerste personage toevoegen
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {characters.map((c) => {
            const st = charStatusText(c.status);
            return (
              <article
                key={c.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                      <span className="truncate">{c.name}</span>
                      {c.is_locked && <Lock className="h-4 w-4 shrink-0 text-emerald-600" aria-label="Vergrendeld" />}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {c.role && <span>{c.role}</span>}
                      {c.role && c.age && <span aria-hidden="true">·</span>}
                      {c.age && <span>{c.age}</span>}
                      {(c.role || c.age) && <span aria-hidden="true">·</span>}
                      <span className={`font-medium ${st.tone}`}>{st.text}</span>
                    </div>
                  </div>

                  {!c.is_locked && (
                    <button
                      type="button"
                      onClick={() => startEdit(c)}
                      className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                    >
                      Bewerken
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">Bronfoto’s ({c.photo_urls?.length || 0})</p>
                    <div className="flex gap-2">
                      {(c.photo_urls || []).map((url, idx) => (
                        <img
                          key={url}
                          src={url}
                          alt={`${c.name} bron ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-14 h-20 rounded-lg object-cover bg-slate-100 dark:bg-slate-800"
                        />
                      ))}
                      {(!c.photo_urls || c.photo_urls.length === 0) && (
                        <div className="w-14 h-20 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                          <ImageIcon className="h-4 w-4" />
                        </div>
                      )}
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">Schoon referentiebeeld</p>
                    {c.reference_image_url ? (
                      <a href={c.reference_image_url} target="_blank" rel="noreferrer" className="block w-24 h-32 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800">
                        <img
                          src={c.reference_image_url}
                          alt={`Referentie ${c.name}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </a>
                    ) : (
                      <div className="w-24 h-32 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 flex items-center justify-center text-xs text-slate-400 text-center px-2">
                        Nog niet gemaakt
                      </div>
                    )}
                  </div>
                </div>

                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1 border-t border-slate-100 dark:border-slate-800 pt-3">
                  {c.appearance && (
                    <p><span className="font-medium text-slate-800 dark:text-slate-200">Uiterlijk:</span> {c.appearance}</p>
                  )}
                  {c.fixed_clothing && (
                    <p><span className="font-medium text-slate-800 dark:text-slate-200">Kleding:</span> {c.fixed_clothing}</p>
                  )}
                  {c.voice_description && (
                    <p><span className="font-medium text-slate-800 dark:text-slate-200">Stem:</span> {c.voice_description}</p>
                  )}
                </div>

                {c.voice_sample_url && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>Stemfragment</span>
                      <span className="font-mono tabular-nums">{c.voice_sample_duration ?? '—'} s</span>
                    </div>
                    <audio controls src={c.voice_sample_url} className="w-full h-9" />
                  </div>
                )}

                {c.error_message && (
                  <p className="text-xs text-red-600 dark:text-red-400">{c.error_message}</p>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex flex-wrap gap-2">
                    {!c.is_locked && c.status === 'ref_ready' && c.reference_image_url && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => approveAndLock(c)}
                        className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold px-3.5 py-2 inline-flex items-center gap-1.5"
                      >
                        <Check className="h-4 w-4" />
                        Goedkeuren &amp; vergrendelen
                      </button>
                    )}

                    {!c.is_locked && c.status !== 'ref_requested' && c.status !== 'ref_generating' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => requestRefOnly(c)}
                        className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium px-3.5 py-2 inline-flex items-center gap-1.5"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {c.reference_image_url ? 'Opnieuw laten maken' : 'Referentiebeeld aanvragen'}
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => deleteCharacter(c)}
                    className="min-h-[44px] rounded-xl px-3 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Verwijder
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
