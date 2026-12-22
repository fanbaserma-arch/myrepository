import { FormEvent, useState } from 'react';
import { SupabaseClient } from '@supabase/supabase-js';
import { LocationRow, LocationStatus } from '@/lib/types';
import { compressImageToJpeg, deleteStorageByPublicUrls, uploadUserAsset } from '@/lib/media';
import { AlertTriangle, Loader2, MapPin, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';

interface Props {
  supabase: SupabaseClient;
  userId: string;
  locations: LocationRow[];
  onRefresh: () => Promise<void>;
}

function locStatusText(status: LocationStatus): { text: string; tone: string } {
  switch (status) {
    case 'ready':
      return { text: 'Klaar voor gebruik', tone: 'text-emerald-700 dark:text-emerald-400' };
    case 'ref_requested':
      return { text: 'Wacht op worker voor afbeelding', tone: 'text-amber-700 dark:text-amber-400' };
    case 'ref_generating':
      return { text: 'Worker maakt afbeelding…', tone: 'text-amber-700 dark:text-amber-400' };
    case 'error':
      return { text: 'Fout bij genereren', tone: 'text-red-700 dark:text-red-400' };
    default:
      return { text: 'Concept', tone: 'text-slate-600 dark:text-slate-400' };
  }
}

export default function LocationsTab({ supabase, userId, locations, onRefresh }: Props) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const blob = await compressImageToJpeg(file, 1024);
      const url = await uploadUserAsset(supabase, userId, 'refs', 'locations', blob, 'jpg', 'image/jpeg');
      setUploadedUrl(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Afbeelding uploaden mislukt.');
    }
    setUploading(false);
  }

  async function saveLocation(e: FormEvent, generateByWorker: boolean) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Vul een locatienaam in.');
      return;
    }
    if (!generateByWorker && !uploadedUrl) {
      setError('Upload een referentiebeeld of kies voor "Laten maken door worker".');
      return;
    }
    if (generateByWorker && !description.trim()) {
      setError('Vul een duidelijke beschrijving in zodat de worker de locatie kan tekenen.');
      return;
    }

    setBusy(true);
    setError(null);
    setMessage(null);

    const { error: insErr } = await supabase.from('locations').insert({
      user_id: userId,
      name: name.trim(),
      description: description.trim(),
      reference_image_url: generateByWorker ? null : uploadedUrl,
      status: generateByWorker ? 'ref_requested' : 'ready',
      error_message: null,
    });

    setBusy(false);
    if (insErr) {
      setError(insErr.message);
      return;
    }

    setName('');
    setDescription('');
    setUploadedUrl(null);
    setShowForm(false);
    setMessage(
      generateByWorker
        ? 'Locatie opgeslagen en aangevraagd bij de worker.'
        : 'Locatie opgeslagen en direct klaar.',
    );
    await onRefresh();
  }

  async function regenerateLocation(loc: LocationRow) {
    if (!loc.description.trim()) {
      setError('Deze locatie heeft een beschrijving nodig om opnieuw gemaakt te worden.');
      return;
    }
    setBusy(true);
    setError(null);
    const { error: upErr } = await supabase
      .from('locations')
      .update({ status: 'ref_requested', error_message: null })
      .eq('id', loc.id);
    setBusy(false);
    if (upErr) {
      setError(upErr.message);
      return;
    }
    setMessage(`Nieuwe afbeelding aangevraagd voor ${loc.name}.`);
    await onRefresh();
  }

  async function deleteLocation(loc: LocationRow) {
    setBusy(true);
    setError(null);
    try {
      await deleteStorageByPublicUrls(supabase, [loc.reference_image_url]);
      const { error: delErr } = await supabase.from('locations').delete().eq('id', loc.id);
      if (delErr) throw delErr;
      setMessage(`${loc.name} verwijderd.`);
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
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Locaties</h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Vaste decorlocaties voor je serie. Upload zelf een afbeelding of laat de worker een passend beeld maken.
          </p>
        </div>
        {!showForm && (
          <button
            type="button"
            onClick={() => {
              setShowForm(true);
              setError(null);
              setMessage(null);
            }}
            className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-4 py-2 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Nieuwe locatie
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

      {showForm && (
        <form
          onSubmit={(e) => saveLocation(e, false)}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">Nieuwe locatie toevoegen</h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[40px] px-3 text-sm text-slate-600 dark:text-slate-400"
            >
              Annuleren
            </button>
          </div>

          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Naam</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Bijv. Regenachtig café aan het kanaal"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Beschrijving (Engels werkt het scherpst)</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Bijv. Cozy dimly lit European corner cafe at dusk, warm amber pendant lamps, rain streaks on tall glass windows, wooden counter, empty foreground"
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm"
            />
          </label>

          <div className="space-y-2">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300 block">
              Referentiebeeld (optioneel als je de worker het laat maken)
            </span>
            {uploadedUrl ? (
              <div className="flex items-start gap-4">
                <img
                  src={uploadedUrl}
                  alt="Locatie voorbeeld"
                  referrerPolicy="no-referrer"
                  className="w-28 h-36 rounded-xl object-cover bg-slate-100 dark:bg-slate-800"
                />
                <button
                  type="button"
                  onClick={() => setUploadedUrl(null)}
                  className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline"
                >
                  Verwijder afbeelding
                </button>
              </div>
            ) : (
              <label className="min-h-[44px] rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 px-4 py-3 inline-flex items-center gap-2 text-sm text-slate-600 dark:text-slate-400 cursor-pointer hover:border-emerald-600 hover:text-emerald-600">
                {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                <span>Eigen locatiebeeld uploaden</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={uploading}
                  onChange={(e) => {
                    handleFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
            )}
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            {uploadedUrl && (
              <button
                type="submit"
                disabled={busy || uploading}
                className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-5 py-2 inline-flex items-center gap-2"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Met eigen foto opslaan
              </button>
            )}
            <button
              type="button"
              disabled={busy || uploading}
              onClick={(e) => saveLocation(e, true)}
              className={`min-h-[44px] rounded-xl text-sm font-semibold px-5 py-2 inline-flex items-center gap-2 ${
                uploadedUrl
                  ? 'border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
              }`}
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Laten maken door worker
            </button>
          </div>
        </form>
      )}

      {locations.length === 0 && !showForm ? (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
          <MapPin className="h-8 w-8 mx-auto text-slate-400" />
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Nog geen locaties. Voeg minimaal 1 locatie toe om de 3 testshots te kunnen starten.
          </p>
          <button
            type="button"
            onClick={() => setShowForm(true)}
            className="min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold px-4 py-2 inline-flex items-center gap-2"
          >
            <Plus className="h-4 w-4" />
            Eerste locatie toevoegen
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {locations.map((loc) => {
            const st = locStatusText(loc.status);
            return (
              <article
                key={loc.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col"
              >
                <div className="aspect-[9/12] bg-slate-100 dark:bg-slate-800 flex items-center justify-center overflow-hidden">
                  {loc.reference_image_url ? (
                    <img
                      src={loc.reference_image_url}
                      alt={loc.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center px-4 text-xs text-slate-400 space-y-1">
                      <MapPin className="h-6 w-6 mx-auto" />
                      <p>Wordt door worker gemaakt</p>
                    </div>
                  )}
                </div>

                <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">{loc.name}</h3>
                    <p className={`text-xs font-medium ${st.tone}`}>{st.text}</p>
                    {loc.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-3 pt-1">
                        {loc.description}
                      </p>
                    )}
                    {loc.error_message && (
                      <p className="text-xs text-red-600 dark:text-red-400 pt-1">{loc.error_message}</p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      disabled={busy || loc.status === 'ref_requested' || loc.status === 'ref_generating'}
                      onClick={() => regenerateLocation(loc)}
                      className="min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Opnieuw maken
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => deleteLocation(loc)}
                      className="min-h-[40px] rounded-lg px-3 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 inline-flex items-center gap-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Verwijder
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
