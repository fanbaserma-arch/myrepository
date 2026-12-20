import { useMemo, useState } from 'react';
import { Settings, isConfigured, sbRequest, resizeImage, dataUrlToBlob, randomRefName, uploadRefPhoto } from '@/lib/api';
import { FormState, Character, emptyCharacter } from '@/lib/form';
import { Loader2, Send, AlertTriangle, Clock, Dice5, X, Plus } from 'lucide-react';

interface Props {
  settings: Settings;
  form: FormState;
  setForm: (f: FormState) => void;
}

const SCENE_OPTIONS = ['auto', '4', '8', '12', '16', '20', '30'];

export default function NewVideoTab({ settings, form, setForm }: Props) {
  const [busy, setBusy] = useState(false);
  const [uploadingIdx, setUploadingIdx] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function update(patch: Partial<FormState>) {
    setForm({ ...form, ...patch });
  }

  function updateChar(idx: number, patch: Partial<Character>) {
    update({ characters: form.characters.map((c, i) => (i === idx ? { ...c, ...patch } : c)) });
  }

  const customWarning = form.ar === 'custom' && (form.width > 864 || form.height > 864);
  const sceneWarn = form.scene_seconds !== 'auto' && Number(form.scene_seconds) > 12;

  const segments = useMemo(() => Math.ceil((Number.isFinite(form.seconds) ? form.seconds : 0) / 4), [form.seconds]);

  function validate(): string | null {
    if (!isConfigured(settings)) return 'Vul eerst de instellingen in.';
    if (!Number.isFinite(form.seconds) || form.seconds < 4 || form.seconds > 120)
      return 'Lengte moet tussen 4 en 120 seconden zijn.';
    if (form.mode === 'direct' && !form.script.trim()) return 'Vul het script in (één scène per regel).';
    if (form.mode === 'plan' && !form.description.trim()) return 'Vul de beschrijving van de video in.';
    if (form.ar === 'custom') {
      for (const [label, v] of [['breedte', form.width], ['hoogte', form.height]] as const) {
        if (!Number.isFinite(v) || v < 256 || v > 1024) return `${label} moet tussen 256 en 1024 pixels zijn.`;
        if (v % 32 !== 0) return `${label} moet een veelvoud van 32 zijn.`;
      }
    }
    return null;
  }

  async function handlePhoto(idx: number, file: File) {
    if (!isConfigured(settings)) {
      setError('Vul eerst de instellingen in.');
      return;
    }
    setError(null);
    setUploadingIdx(idx);
    try {
      const dataUrl = await resizeImage(file);
      const blob = dataUrlToBlob(dataUrl);
      const name = randomRefName();
      const res = await uploadRefPhoto(settings, blob, name);
      if (res.ok) {
        updateChar(idx, { photo_url: res.data });
      } else {
        setError(res.message);
      }
    } catch {
      setError('Kon de foto niet verwerken. Gebruik een JPG- of PNG-bestand.');
    }
    setUploadingIdx(null);
  }

  async function submit() {
    const v = validate();
    if (v) {
      setError(v);
      setSuccess(null);
      return;
    }
    setError(null);
    setSuccess(null);
    setBusy(true);

    const chars = form.characters
      .filter((c) => c.name.trim() || c.description.trim())
      .map((c) => [c.name.trim(), c.description.trim()].filter(Boolean).join(': '))
      .join(', ');

    const params: Record<string, unknown> = {
      seconds: Math.round(form.seconds),
      ar: form.ar === 'custom' ? 'custom' : form.ar,
      description: form.description.trim(),
      scene_seconds: form.scene_seconds === 'auto' ? 'auto' : Number(form.scene_seconds),
      characters: form.characters
        .filter((c) => c.name.trim() || c.description.trim() || c.photo_url)
        .map((c) => ({
          name: c.name.trim(),
          description: c.description.trim(),
          photo_url: c.photo_url,
          face: c.face.trim(),
          hair: c.hair.trim(),
          eyes: c.eyes.trim(),
          body: c.body.trim(),
          clothing: c.clothing.trim(),
          accessories: c.accessories.trim(),
          voice: c.voice.trim(),
          speech: c.speech.trim(),
          emotions: c.emotions.trim(),
        })),
      theme: form.theme.trim(),
      quality: form.quality,
      seed: form.seed.trim() === '' ? null : Number(form.seed),
      negative: form.negative.trim(),
      strict_refs: form.strict_refs,
      director: form.director,
      chars,
      script: form.mode === 'direct' ? form.script.trim() : '',
    };
    if (form.ar === 'custom') {
      params.width = Math.round(form.width);
      params.height = Math.round(form.height);
    }
    const status = form.mode === 'plan' ? 'plan_requested' : 'queued';

    const res = await sbRequest<unknown>(settings, 'jobs', {
      method: 'POST',
      body: JSON.stringify({ status, params }),
    });
    setBusy(false);
    if (res.ok) {
      setSuccess('In de wachtrij gezet.');
    } else if (res.status === 401 || res.status === 403) {
      setError('Controleer je key.');
    } else if (res.status === 404) {
      setError('Fout 404: de tabel "jobs" bestaat niet in dit project.');
    } else {
      setError(res.message);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="block">
          <span className="text-sm text-slate-700 dark:text-slate-300">Lengte in seconden (4–120)</span>
          <input
            type="number"
            min={4}
            max={120}
            value={Number.isFinite(form.seconds) ? form.seconds : ''}
            onChange={(e) => update({ seconds: e.target.value === '' ? NaN : Number(e.target.value) })}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </label>
        <label className="block">
          <span className="text-sm text-slate-700 dark:text-slate-300">Formaat</span>
          <select
            value={form.ar}
            onChange={(e) => update({ ar: e.target.value as FormState['ar'] })}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="9:16">9:16</option>
            <option value="16:9">16:9</option>
            <option value="1:1">1:1</option>
            <option value="4:5">4:5</option>
            <option value="custom">Eigen</option>
          </select>
        </label>
        {form.ar === 'custom' && (
          <>
            <label className="block">
              <span className="text-sm text-slate-700 dark:text-slate-300">Breedte (256–1024, veelvoud van 32)</span>
              <input
                type="number"
                min={256}
                max={1024}
                step={32}
                value={Number.isFinite(form.width) ? form.width : ''}
                onChange={(e) => update({ width: e.target.value === '' ? NaN : Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </label>
            <label className="block">
              <span className="text-sm text-slate-700 dark:text-slate-300">Hoogte (256–1024, veelvoud van 32)</span>
              <input
                type="number"
                min={256}
                max={1024}
                step={32}
                value={Number.isFinite(form.height) ? form.height : ''}
                onChange={(e) => update({ height: e.target.value === '' ? NaN : Number(e.target.value) })}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </label>
          </>
        )}
        <label className="block">
          <span className="text-sm text-slate-700 dark:text-slate-300">Scènelengte</span>
          <select
            value={form.scene_seconds}
            onChange={(e) => update({ scene_seconds: e.target.value })}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            {SCENE_OPTIONS.map((o) => (
              <option key={o} value={o}>
                {o === 'auto' ? 'Auto' : `${o} sec`}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-sm text-slate-700 dark:text-slate-300">Kwaliteit</span>
          <select
            value={form.quality}
            onChange={(e) => update({ quality: e.target.value })}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="draft">Concept (snel)</option>
            <option value="normaal">Normaal</option>
            <option value="hoog">Hoog</option>
          </select>
        </label>
        <label className="block">
          <span className="text-sm text-slate-700 dark:text-slate-300">Thema / stijl</span>
          <input
            type="text"
            value={form.theme}
            maxLength={200}
            onChange={(e) => update({ theme: e.target.value })}
            placeholder="bijv. filmisch, warm avondlicht"
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </label>
        <label className="block">
          <span className="text-sm text-slate-700 dark:text-slate-300">Seed (optioneel)</span>
          <span className="mt-1 flex gap-2">
            <input
              type="number"
              value={form.seed}
              onChange={(e) => update({ seed: e.target.value })}
              placeholder="willekeurig"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="button"
              onClick={() => update({ seed: String(Math.floor(Math.random() * 2147483647)) })}
              title="Willekeurige seed"
              className="shrink-0 rounded-lg border border-slate-300 dark:border-slate-600 px-3 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Dice5 className="h-4 w-4" />
            </button>
          </span>
        </label>
      </div>

      <label className="block">
        <span className="text-sm text-slate-700 dark:text-slate-300">Beschrijf de hele video</span>
        <textarea
          value={form.description}
          onChange={(e) => update({ description: e.target.value })}
          rows={4}
          placeholder="Wat moet er gebeuren, in welke volgorde, met welke sfeer?"
          className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
      </label>

      <div>
        <div className="flex items-center justify-between">
          <span className="text-sm text-slate-700 dark:text-slate-300">Personages (max 4, optioneel)</span>
          {form.characters.length < 4 && (
            <button
              type="button"
              onClick={() => update({ characters: [...form.characters, emptyCharacter()] })}
              className="inline-flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <Plus className="h-4 w-4" />
              Toevoegen
            </button>
          )}
        </div>
        {form.characters.length === 0 && (
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Nog geen personages toegevoegd.
          </p>
        )}
        <div className="mt-2 space-y-3">
          {form.characters.map((c, idx) => (
            <div
              key={idx}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2"
            >
              <div className="flex items-start gap-3">
                <div className="shrink-0">
                  {c.photo_url ? (
                    <img
                      src={c.photo_url}
                      alt={`Foto van ${c.name || `persoon ${idx + 1}`}`}
                      className="h-14 w-14 rounded-lg object-cover"
                    />
                  ) : (
                    <label className="h-14 w-14 rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 cursor-pointer hover:border-emerald-500 hover:text-emerald-600 text-center">
                      {uploadingIdx === idx ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Foto'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) handlePhoto(idx, f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                  {c.photo_url && (
                    <button
                      type="button"
                      onClick={() => updateChar(idx, { photo_url: '' })}
                      className="mt-1 block mx-auto text-xs text-red-600 dark:text-red-400 hover:underline"
                    >
                      Verwijder
                    </button>
                  )}
                </div>
                <div className="flex-1 space-y-2">
                  <input
                    type="text"
                    value={c.name}
                    maxLength={120}
                    onChange={(e) => updateChar(idx, { name: e.target.value })}
                    placeholder="Naam"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-1.5 text-sm"
                  />
                  <textarea
                    value={c.description}
                    maxLength={600}
                    onChange={(e) => updateChar(idx, { description: e.target.value })}
                    rows={2}
                    placeholder="Beschrijving (optioneel): leeftijd, kleding, karakter…"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-1.5 text-sm"
                  />
                  <details className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-2">
                    <summary className="text-xs font-medium text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                      Uitgebreid profiel (gezicht, haar, stem…)
                    </summary>
                    <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {([
                        ['face', 'Gezichtskenmerken'],
                        ['hair', 'Haar'],
                        ['eyes', 'Ogen'],
                        ['body', 'Lichaamsbouw'],
                        ['clothing', 'Kleding'],
                        ['accessories', 'Accessoires'],
                        ['voice', 'Stem'],
                        ['speech', 'Spreekstijl'],
                        ['emotions', 'Emotionele kenmerken'],
                      ] as const).map(([key, label]) => (
                        <label key={key} className="block">
                          <span className="text-xs text-slate-500 dark:text-slate-400">{label}</span>
                          <input
                            type="text"
                            value={c[key]}
                            maxLength={200}
                            onChange={(e) => updateChar(idx, { [key]: e.target.value })}
                            className="mt-0.5 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-2 py-1 text-xs"
                          />
                        </label>
                      ))}
                    </div>
                  </details>
                </div>
                <button
                  type="button"
                  onClick={() => update({ characters: form.characters.filter((_, i) => i !== idx) })}
                  title="Personage verwijderen"
                  className="text-slate-400 hover:text-red-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <label className="block">
        <span className="text-sm text-slate-700 dark:text-slate-300">Negatieve prompt (wat moet er niet in?)</span>
        <input
          type="text"
          value={form.negative}
          maxLength={300}
          onChange={(e) => update({ negative: e.target.value })}
          placeholder="bijv. tekst in beeld, vervormde handen"
          className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
        />
      </label>

      <label className="flex items-start gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3">
        <input
          type="checkbox"
          checked={form.strict_refs}
          onChange={(e) => update({ strict_refs: e.target.checked })}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-500"
        />
        <span className="text-sm text-slate-700 dark:text-slate-300">
          <span className="font-medium">Strikte personageverwijzing</span>
          <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            De worker gebruikt de geüploade referentiefoto's bij élke scène waarin het personage voorkomt en controleert
            het resultaat hiertegen. Uitschakelen geeft de worker meer vrijheid, ten koste van herkenbaarheid.
          </span>
        </span>
      </label>

      <details className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
        <summary className="px-4 py-3 text-sm font-medium text-slate-900 dark:text-white cursor-pointer select-none">
          Regie-instellingen (geavanceerd)
          <span className="block text-xs font-normal text-slate-500 dark:text-slate-400 mt-0.5">
            Alles op Auto laat de worker kiezen. Wat je hier expliciet invult, wordt niet overruled.
          </span>
        </summary>
        <div className="px-4 pb-4 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-200 dark:border-slate-700 pt-3">
          {([
            ['language', 'Taal', 'bijv. nl of en'],
            ['fps', 'FPS', 'auto, 24, 25, 30, 50, 60'],
            ['export_res', 'Exportresolutie', 'auto, 480p, 720p, 1080p'],
            ['codec', 'Videocodec', 'auto, h264, h265'],
            ['bitrate', 'Bitrate', 'bijv. 6M (leeg = automatisch)'],
            ['audio_format', 'Audioformaat', 'auto, aac, mp3'],
            ['sample_rate', 'Sample rate', 'auto, 44100, 48000'],
            ['channels', 'Audiokanalen', 'auto, mono, stereo'],
            ['subtitles', 'Ondertiteling', 'none, baked, srt, vtt'],
            ['subtitle_size', 'Ondertitel-grootte', 'bijv. 28 (leeg = automatisch)'],
            ['subtitle_pos', 'Ondertitel-positie', 'onder, boven, midden'],
            ['video_model', 'Videomodel', 'auto of modelnaam'],
            ['image_model', 'Beeldmodel', 'auto of modelnaam'],
            ['voice_model', 'Stemmodel', 'auto of modelnaam'],
            ['upscaling', 'Upscaling', 'auto, uit, 2x'],
            ['interpolation', 'Frame-interpolatie', 'auto, uit, 2x'],
            ['motion', 'Bewegingsintensiteit', 'auto, laag, midden, hoog'],
            ['camera', 'Camerastijl', 'bijv. rustig, statief, handheld'],
            ['transition', 'Overgangsstijl', 'hard, crossfade, fade'],
          ] as const).map(([key, label, ph]) => (
            <label key={key} className="block">
              <span className="text-sm text-slate-700 dark:text-slate-300">{label}</span>
              <input
                type="text"
                value={form.director[key]}
                maxLength={120}
                onChange={(e) => update({ director: { ...form.director, [key]: e.target.value } })}
                placeholder={ph}
                className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </label>
          ))}
          <p className="sm:col-span-2 text-xs text-slate-500 dark:text-slate-400">
            Let op: niet ieder model ondersteunt iedere instelling. De worker gebruikt de eerste keer een rapport om te
            tonen wat wél en niet is ondersteund.
          </p>
        </div>
      </details>

      <fieldset className="space-y-2">
        <legend className="text-sm text-slate-700 dark:text-slate-300">Modus</legend>
        <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
          <input
            type="radio"
            name="mode"
            checked={form.mode === 'plan'}
            onChange={() => update({ mode: 'plan' })}
            className="mt-0.5 h-4 w-4 text-emerald-600 focus:ring-emerald-500"
          />
          Eerst plan laten maken
        </label>
        <label className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300">
          <input
            type="radio"
            name="mode"
            checked={form.mode === 'direct'}
            onChange={() => update({ mode: 'direct' })}
            className="mt-0.5 h-4 w-4 text-emerald-600 focus:ring-emerald-500"
          />
          Direct genereren
        </label>
      </fieldset>

      {form.mode === 'direct' && (
        <label className="block">
          <span className="text-sm text-slate-700 dark:text-slate-300">Script (één scène per regel)</span>
          <textarea
            value={form.script}
            onChange={(e) => update({ script: e.target.value })}
            rows={6}
            placeholder={'Scène 1: ochtendgloren over de haven\nScène 2: de visser gooit het net uit'}
            className="mt-1 w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </label>
      )}

      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3 text-sm text-slate-700 dark:text-slate-300 space-y-1">
        <p className="flex items-start gap-2">
          <Clock className="h-4 w-4 mt-0.5 shrink-0 text-slate-400" />
          <span>
            Schatting: ongeveer {segments * 3} tot {segments * 10} min. Bij meer dan 30 seconden video duurt het
            genereren merkbaar lang.
          </span>
        </p>
        {customWarning && (
          <p className="flex items-start gap-2 text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>Bij meer dan 864 pixels aan een zijde wordt het genereren trager en minder betrouwbaar.</span>
          </p>
        )}
        {sceneWarn && (
          <p className="flex items-start gap-2 text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>Langere scènes kunnen minder stabiel worden.</span>
          </p>
        )}
      </div>

      <button
        onClick={submit}
        disabled={busy}
        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        Genereer video
      </button>

      {success && (
        <p className="rounded-lg bg-emerald-50 dark:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-200">
          {success}
        </p>
      )}
      {error && (
        <p className="rounded-lg bg-red-50 dark:bg-red-900/40 border border-red-200 dark:border-red-800 px-3 py-2 text-sm text-red-800 dark:text-red-200 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
