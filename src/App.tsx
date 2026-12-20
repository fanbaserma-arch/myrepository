import { useEffect, useState } from 'react';
import { Settings, isConfigured } from '@/lib/api';
import SettingsPanel from '@/components/SettingsPanel';
import NewVideoTab from '@/components/NewVideoTab';
import { FormState, INITIAL_FORM, formFromParams } from '@/lib/form';
import JobsTab from '@/components/JobsTab';
import ViralTab from '@/components/ViralTab';
import AutopilotTab from '@/components/AutopilotTab';
import YoutubeTab from '@/components/YoutubeTab';
import DocsTab from '@/components/DocsTab';
import TemplateBar from '@/components/TemplateBar';
import { Sun, Moon, Clapperboard } from 'lucide-react';

const STORAGE_KEY = 'avp_settings';

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Settings>;
      if (parsed && typeof parsed === 'object') {
        return {
          url: typeof parsed.url === 'string' ? parsed.url : '',
          key: typeof parsed.key === 'string' ? parsed.key : '',
        };
      }
    }
  } catch {
    /* opslag niet beschikbaar of beschadigd */
  }
  return { url: '', key: '' };
}

type TabId = 'nieuw' | 'jobs' | 'autopilot' | 'viral' | 'youtube' | 'docs';

const TABS: { id: TabId; label: string }[] = [
  { id: 'nieuw', label: 'Nieuwe video' },
  { id: 'jobs', label: 'Jobs' },
  { id: 'autopilot', label: 'Autopilot' },
  { id: 'viral', label: 'Viral reeks' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'docs', label: 'Documentatie' },
];

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [tab, setTab] = useState<TabId>('nieuw');
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [dark, setDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('avp_theme') === 'dark';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try {
      localStorage.setItem('avp_theme', dark ? 'dark' : 'light');
    } catch {
      /* opslag niet beschikbaar */
    }
  }, [dark]);

  function changeSettings(s: Settings) {
    setSettings(s);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
    } catch {
      /* opslag niet beschikbaar */
    }
  }

  function duplicateIntoForm(params: Record<string, unknown>) {
    setForm(formFromParams(params));
    setTab('nieuw');
  }

  const configured = isConfigured(settings);

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-white transition-colors">
      <header className="sticky top-0 z-10 bg-white/90 dark:bg-slate-900/90 backdrop-blur border-b border-slate-200 dark:border-slate-700">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
          <h1 className="flex items-center gap-2 font-semibold">
            <Clapperboard className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            AI Video Paneel
          </h1>
          <button
            onClick={() => setDark((d) => !d)}
            aria-label={dark ? 'Lichte modus' : 'Donkere modus'}
            className="rounded-lg border border-slate-300 dark:border-slate-600 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-4 space-y-4 pb-16">
        <SettingsPanel settings={settings} onChange={changeSettings} />

        {!configured && (
          <p className="rounded-lg bg-amber-50 dark:bg-amber-900/40 border border-amber-200 dark:border-amber-800 px-3 py-2 text-sm text-amber-800 dark:text-amber-200">
            Vul eerst de instellingen in.
          </p>
        )}

        <nav className="flex gap-1 overflow-x-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-1 shadow-sm">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex-1 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                tab === t.id
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-sm p-4">
          {tab === 'nieuw' && (
            <div className="space-y-4">
              <TemplateBar form={form} onLoad={setForm} />
              <NewVideoTab settings={settings} form={form} setForm={setForm} />
            </div>
          )}
          {tab === 'jobs' && <JobsTab settings={settings} onDuplicate={duplicateIntoForm} />}
          {tab === 'autopilot' && <AutopilotTab settings={settings} />}
          {tab === 'viral' && <ViralTab settings={settings} />}
          {tab === 'youtube' && <YoutubeTab settings={settings} />}
          {tab === 'docs' && <DocsTab />}
        </section>
      </main>
    </div>
  );
}
