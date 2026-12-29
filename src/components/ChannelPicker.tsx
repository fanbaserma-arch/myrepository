import { Clapperboard, Folder, Moon, Sun } from 'lucide-react';

export type ChannelId = 'Unspoken_Standard' | 'Untold_Reign';

interface Props {
  dark: boolean;
  onToggleDark: () => void;
  onSelectChannel: (channel: ChannelId) => void;
}

export default function ChannelPicker({ dark, onToggleDark, onSelectChannel }: Props) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 h-14 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-bold text-base tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            <Clapperboard className="h-5 w-5 text-slate-900 dark:text-[#F4E34A]" />
            <span>AI-seriestudio</span>
          </div>
          <button
            type="button"
            onClick={onToggleDark}
            aria-label={dark ? 'Lichte weergave' : 'Donkere weergave'}
            className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-16">
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="space-y-1">
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Kanalen</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Kies een kanaalmap om de studio te openen.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <button
              type="button"
              onClick={() => onSelectChannel('Unspoken_Standard')}
              className="group flex flex-col items-start justify-start h-full w-full text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60 p-6 transition-colors focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-[#F4E34A]"
            >
              <div className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center mb-4">
                <Folder className="h-5 w-5 text-slate-900 dark:text-[#F4E34A]" />
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Unspoken_Standard
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Open de bestaande studio met alle video’s en instellingen.
              </p>
            </button>

            <button
              type="button"
              onClick={() => onSelectChannel('Untold_Reign')}
              className="group flex flex-col items-start justify-start h-full w-full text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/60 p-6 transition-colors focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-[#F4E34A]"
            >
              <div className="w-11 h-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center mb-4">
                <Folder className="h-5 w-5 text-slate-900 dark:text-[#F4E34A]" />
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Untold_Reign
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Open dezelfde studio-interface met de eigen video’s van Untold_Reign.
              </p>
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
