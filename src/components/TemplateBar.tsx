import { useState } from 'react';
import { FormState, INITIAL_FORM, Character } from '@/lib/form';
import { Save, FolderOpen, Trash2, Loader2 } from 'lucide-react';

const KEY = 'avp_templates';

interface Template {
  name: string;
  form: Omit<FormState, 'characters'> & {
    characters: Array<Character>;
  };
}

function loadTemplates(): Template[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t): t is Template => t && typeof t === 'object' && typeof (t as Template).name === 'string')
      .map((t) => ({ name: t.name, form: { ...INITIAL_FORM, ...t.form } }));
  } catch {
    return [];
  }
}

function saveTemplates(list: Template[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

interface Props {
  form: FormState;
  onLoad: (f: FormState) => void;
}

export default function TemplateBar({ form, onLoad }: Props) {
  const [templates, setTemplates] = useState<Template[]>(loadTemplates);
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [flash, setFlash] = useState<'ok' | 'err' | null>(null);

  function flashMsg(text: string, kind: 'ok' | 'err') {
    setMsg(text);
    setFlash(kind);
    setTimeout(() => setMsg(null), 2500);
  }

  function stripForm(f: FormState): Template['form'] {
    return {
      ...f,
      characters: f.characters.map((c) => ({
        name: c.name,
        description: c.description,
        photo_url: '',
        face: c.face,
        hair: c.hair,
        eyes: c.eyes,
        body: c.body,
        clothing: c.clothing,
        accessories: c.accessories,
        voice: c.voice,
        speech: c.speech,
        emotions: c.emotions,
      })),
    };
  }

  function save() {
    const tplName = name.trim() || `Sjabloon ${new Date().toLocaleString('nl-NL', { dateStyle: 'short', timeStyle: 'short' })}`;
    const next = [...templates.filter((t) => t.name !== tplName), { name: tplName, form: stripForm(form) }];
    if (saveTemplates(next)) {
      setTemplates(next);
      setName('');
      flashMsg(`Sjabloon "${tplName}" opgeslagen.`, 'ok');
    } else {
      flashMsg('Kon het sjabloon niet opslaan in deze browser.', 'err');
    }
  }

  function apply(t: Template) {
    onLoad({ ...INITIAL_FORM, ...t.form });
    flashMsg(`Sjabloon "${t.name}" ingeladen.`, 'ok');
  }

  function remove(t: Template) {
    const next = templates.filter((x) => x.name !== t.name);
    if (saveTemplates(next)) {
      setTemplates(next);
    } else {
      flashMsg('Kon het sjabloon niet verwijderen.', 'err');
    }
  }

  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Naam voor dit sjabloon"
          className="flex-1 min-w-40 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-900 dark:text-white px-3 py-1.5 text-sm"
        />
        <button
          type="button"
          onClick={save}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 px-3 py-1.5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700"
        >
          <Save className="h-4 w-4" />
          Opslaan als sjabloon
        </button>
      </div>
      {templates.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {templates.map((t) => (
            <li
              key={t.name}
              className="inline-flex items-center gap-1 rounded-full border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 pl-3 pr-1 py-1 text-xs text-slate-700 dark:text-slate-200"
            >
              <button type="button" onClick={() => apply(t)} className="hover:underline text-left max-w-48 truncate">
                {t.name}
              </button>
              <button
                type="button"
                onClick={() => remove(t)}
                title="Sjabloon verwijderen"
                className="rounded-full p-0.5 text-slate-400 hover:text-red-600"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {msg && (
        <p className={`text-xs flex items-center gap-1 ${flash === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}`}>
          {flash === 'ok' ? <FolderOpen className="h-3 w-3" /> : <Loader2 className="h-3 w-3" />}
          {msg}
        </p>
      )}
    </div>
  );
}
