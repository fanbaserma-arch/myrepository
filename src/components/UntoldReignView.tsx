import { FormEvent, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronRight,
  Clapperboard,
  Copy,
  ExternalLink,
  FileText,
  Film,
  Folder,
  FolderOpen,
  LogOut,
  Moon,
  Plus,
  RefreshCw,
  Send,
  Sun,
  Terminal,
  Trash2,
} from 'lucide-react';
import storyData from '../../channels/Untold_Reign/story.json';

type TabId = 'videos' | 'concepts' | 'new' | 'autopilot' | 'post' | 'setup' | 'detail';
type FormatFilter = 'all' | '9:16' | '16:9';
type SortMode = 'recent' | 'viral';

interface UntoldVideoItem {
  id: string;
  title: string;
  script: string;
  format: '9:16' | '16:9';
  durationSec: number;
  status: 'test' | 'draft';
  historicalBasis?: string;
  label?: string;
  sources?: string[];
  scenes?: typeof storyData.scenes;
  updatedAt: string;
}

const LOCAL_CONCEPTS_KEY = 'untold_reign_concepts_v1';

function loadLocalConcepts(): UntoldVideoItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_CONCEPTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as UntoldVideoItem[]) : [];
  } catch {
    return [];
  }
}

function saveLocalConcepts(items: UntoldVideoItem[]) {
  try {
    localStorage.setItem(LOCAL_CONCEPTS_KEY, JSON.stringify(items));
  } catch {
    /* opslag niet beschikbaar */
  }
}

interface Props {
  dark: boolean;
  onToggleDark: () => void;
  onBackToChannels: () => void;
}

export default function UntoldReignView({ dark, onToggleDark, onBackToChannels }: Props) {
  const [activeTab, setActiveTab] = useState<TabId>('videos');
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [formatFilter, setFormatFilter] = useState<FormatFilter>('all');
  const [concepts, setConcepts] = useState<UntoldVideoItem[]>(loadLocalConcepts);
  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [copiedPromptId, setCopiedPromptId] = useState<number | null>(null);
  const [copiedWorkflowPath, setCopiedWorkflowPath] = useState(false);

  // Nieuw concept formulier (lokaal opgeslagen, geen databasewijzigingen)
  const [draftTitle, setDraftTitle] = useState('');
  const [draftScript, setDraftScript] = useState('');
  const [draftFormat, setDraftFormat] = useState<'9:16' | '16:9'>('9:16');
  const [feedback, setFeedback] = useState<string | null>(null);

  const builtInVideos: UntoldVideoItem[] = useMemo(() => {
    const totalSec = Math.round(storyData.scenes.reduce((acc, sc) => acc + sc.duration, 0));
    return [
      {
        id: 'untold-story-001',
        title: storyData.title,
        script: storyData.scenes.map((s) => s.narration).join(' '),
        format: '9:16',
        durationSec: totalSec,
        status: 'test',
        historicalBasis: storyData.historical_basis,
        label: storyData.label,
        sources: storyData.sources,
        scenes: storyData.scenes,
        updatedAt: '2026-12-29T00:00:00.000Z',
      },
    ];
  }, []);

  const allVideos = useMemo(() => [...builtInVideos, ...concepts], [builtInVideos, concepts]);

  const visibleVideos = useMemo(() => {
    const filtered = builtInVideos.filter((v) =>
      formatFilter === 'all' ? true : v.format === formatFilter,
    );
    return [...filtered].sort((a, b) =>
      sortMode === 'recent' ? b.updatedAt.localeCompare(a.updatedAt) : b.durationSec - a.durationSec,
    );
  }, [builtInVideos, formatFilter, sortMode]);

  const selectedVideo = useMemo(
    () => allVideos.find((v) => v.id === selectedVideoId) ?? builtInVideos[0],
    [allVideos, builtInVideos, selectedVideoId],
  );

  function openVideo(video: UntoldVideoItem) {
    setSelectedVideoId(video.id);
    setActiveTab('detail');
    window.scrollTo({ top: 0, behavior: 'auto' });
  }

  function handleSaveDraft(e: FormEvent) {
    e.preventDefault();
    const title = draftTitle.trim();
    const script = draftScript.trim();
    if (!title || !script) {
      setFeedback('Vul eerst een titel en scripttekst in.');
      return;
    }
    const wordCount = script.split(/\s+/).filter(Boolean).length;
    const estSeconds = Math.max(15, Math.round(wordCount / 2.3));
    const item: UntoldVideoItem = {
      id: `untold-draft-${Date.now()}`,
      title,
      script,
      format: draftFormat,
      durationSec: estSeconds,
      status: 'draft',
      updatedAt: new Date().toISOString(),
    };
    const next = [item, ...concepts];
    setConcepts(next);
    saveLocalConcepts(next);
    setDraftTitle('');
    setDraftScript('');
    setFeedback(`‘${title}’ is lokaal opgeslagen onder Concepten.`);
    setActiveTab('concepts');
  }

  function handleDeleteConcept(id: string) {
    const target = concepts.find((c) => c.id === id);
    const next = concepts.filter((c) => c.id !== id);
    setConcepts(next);
    saveLocalConcepts(next);
    if (selectedVideoId === id) {
      setSelectedVideoId(null);
      setActiveTab('concepts');
    }
    if (target) {
      setFeedback(`‘${target.title}’ is verwijderd.`);
    }
  }

  function handleCopyPrompt(id: number, prompt: string) {
    navigator.clipboard?.writeText(prompt).catch(() => {});
    setCopiedPromptId(id);
    window.setTimeout(() => setCopiedPromptId(null), 2000);
  }

  function handleCopyWorkflowPath() {
    navigator.clipboard?.writeText('.github/workflows/untold_reign_test.yml').catch(() => {});
    setCopiedWorkflowPath(true);
    window.setTimeout(() => setCopiedWorkflowPath(false), 2000);
  }

  function handleRefresh() {
    setConcepts(loadLocalConcepts());
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Zelfde header en navigatie als Unspoken_Standard */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-4 md:h-14 flex flex-col md:flex-row md:items-center md:justify-between md:gap-8">
          <div className="h-12 md:h-auto flex items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onBackToChannels}
                aria-label="Terug naar kanalen"
                title="Terug naar kanalen"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('videos')}
                className="flex items-center gap-2 font-bold text-base tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
              >
                <Clapperboard className="h-5 w-5 text-slate-900 dark:text-[#F4E34A]" />
                <span>Untold_Reign</span>
              </button>
            </div>

            <button
              type="button"
              onClick={onBackToChannels}
              className="md:hidden min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Kanalen</span>
            </button>
          </div>

          <nav
            aria-label="Hoofdnavigatie"
            className="flex items-center justify-between md:justify-center gap-1.5 sm:gap-5 md:gap-6 border-t border-slate-100 dark:border-slate-800/80 md:border-t-0 overflow-x-auto"
          >
            <button
              type="button"
              onClick={() => setActiveTab('videos')}
              className={`min-h-[40px] px-0.5 text-[11px] sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'videos'
                  ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Video’s
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('concepts')}
              className={`min-h-[40px] px-0.5 text-[11px] sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'concepts'
                  ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Concepten
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('new')}
              className={`min-h-[40px] px-0.5 text-[11px] sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'new'
                  ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Nieuwe video
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('autopilot')}
              className={`min-h-[40px] px-0.5 text-[11px] sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                activeTab === 'autopilot'
                  ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Autopilot
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('post')}
              className={`min-h-[40px] px-0.5 text-[11px] sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors inline-flex items-center gap-1 ${
                activeTab === 'post'
                  ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Send className="hidden sm:block h-3.5 w-3.5 shrink-0" />
              <span>Video posten</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('setup')}
              className={`min-h-[40px] px-0.5 text-[11px] sm:text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors inline-flex items-center gap-1 ${
                activeTab === 'setup'
                  ? 'border-slate-900 dark:border-[#F4E34A] text-slate-900 dark:text-white'
                  : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {activeTab === 'setup' ? (
                <FolderOpen className="hidden sm:block h-4 w-4 shrink-0" />
              ) : (
                <Folder className="hidden sm:block h-4 w-4 shrink-0" />
              )}
              <span>Setup</span>
            </button>
          </nav>

          <button
            type="button"
            onClick={onBackToChannels}
            className="hidden md:inline-flex min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Kanalen</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-6 pb-12 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {activeTab === 'videos' ? (
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Video’s</h1>
          ) : activeTab === 'concepts' ? (
            <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Concepten</h1>
          ) : (
            <button
              type="button"
              onClick={() =>
                setActiveTab(
                  activeTab === 'detail' && selectedVideo?.status === 'draft' ? 'concepts' : 'videos',
                )
              }
              className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="h-4 w-4" />
              {activeTab === 'detail' && selectedVideo?.status === 'draft'
                ? 'Terug naar concepten'
                : 'Terug naar video’s'}
            </button>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRefresh}
              aria-label="Ververs lijst"
              className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onToggleDark}
              aria-label={dark ? 'Lichte weergave' : 'Donkere weergave'}
              className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {(activeTab === 'videos' || activeTab === 'concepts') && (
              <button
                type="button"
                onClick={() => setActiveTab('new')}
                className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 text-sm font-semibold px-4 py-2 inline-flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                Nieuwe video
              </button>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
          <span>
            Je bekijkt de eigen video’s van <strong>Untold_Reign</strong> (testmodus, lokaal gescheiden van Unspoken_Standard en zonder database of automatische uploads).
          </span>
          <button
            type="button"
            onClick={() => setActiveTab('setup')}
            className="text-xs font-semibold text-slate-900 dark:text-[#F4E34A] hover:underline whitespace-nowrap shrink-0"
          >
            Bekijk test-workflow
          </button>
        </div>

        {feedback && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
            <span>{feedback}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs font-semibold underline shrink-0"
            >
              Sluit
            </button>
          </div>
        )}

        {activeTab === 'videos' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                <span>Sortering</span>
                <select
                  aria-label="Sortering"
                  value={sortMode}
                  onChange={(e) => setSortMode(e.target.value as SortMode)}
                  className="min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm font-medium text-slate-900 dark:text-white"
                >
                  <option value="recent">Recent</option>
                  <option value="viral">Meest viraal (views uit YT Studio)</option>
                </select>
              </label>

              <div
                role="group"
                aria-label="Formaat filter"
                className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-1"
              >
                {(['all', '9:16', '16:9'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => setFormatFilter(fmt)}
                    className={`min-h-[30px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                      formatFilter === fmt
                        ? 'bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c]'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {fmt === 'all' ? 'Alle' : fmt}
                  </button>
                ))}
              </div>
            </div>

            {visibleVideos.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
                <Film className="h-8 w-8 mx-auto text-slate-400" />
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Geen video’s voor dit formaat.
                </p>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
                <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 sm:gap-4 px-4 sm:px-5 py-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60">
                  <span>Titel</span>
                  <span className="text-right">Lengte</span>
                  <span className="text-right">Actie</span>
                </div>
                {visibleVideos.map((v) => (
                  <div
                    key={v.id}
                    className="w-full grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 sm:gap-4 px-4 sm:px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => openVideo(v)}
                      className="min-w-0 text-left text-sm font-semibold text-slate-900 dark:text-white truncate hover:underline"
                    >
                      {v.title}
                    </button>
                    <span className="text-sm font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {v.durationSec}s
                    </span>
                    <button
                      type="button"
                      onClick={() => openVideo(v)}
                      className="min-h-[36px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <span>Openen</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'concepts' &&
          (concepts.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
              <FileText className="h-8 w-8 mx-auto text-slate-400" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Nog geen concepten voor Untold_Reign. Start met een nieuw script om een concept op te slaan.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('new')}
                className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] text-sm font-semibold px-4 py-2 inline-flex items-center gap-2"
              >
                <Plus className="h-4 w-4" />
                Nieuw concept
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
              {concepts.map((v) => (
                <div
                  key={v.id}
                  onClick={() => openVideo(v)}
                  className="w-full text-left px-5 py-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors flex flex-wrap items-center justify-between gap-4 cursor-pointer"
                >
                  <div className="min-w-0 space-y-1 flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {v.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {v.format} · {v.durationSec}s
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      onClick={() => handleDeleteConcept(v.id)}
                      aria-label={`Verwijder video ${v.title}`}
                      className="min-h-[36px] rounded-xl border border-red-200 dark:border-red-900/70 bg-red-50/70 dark:bg-red-950/30 hover:bg-red-100 dark:hover:bg-red-950/60 px-3 py-1 text-xs font-semibold text-red-700 dark:text-red-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                      <span>Verwijder video</span>
                    </button>
                    <ChevronRight className="h-4 w-4 text-slate-400 ml-1" />
                  </div>
                </div>
              ))}
            </div>
          ))}

        {activeTab === 'new' && (
          <form
            onSubmit={handleSaveDraft}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <div className="space-y-1">
              <h1 className="text-lg font-semibold text-slate-900 dark:text-white">
                Nieuwe video (Untold_Reign)
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Schrijf een lokaal concept voor Untold_Reign. Deze opslag is volledig gescheiden van Unspoken_Standard.
              </p>
            </div>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Titel</span>
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="Bijv. The King Who Gave Everything Away"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-[#F4E34A]"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Formaat</span>
              <select
                value={draftFormat}
                onChange={(e) => setDraftFormat(e.target.value as '9:16' | '16:9')}
                className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2 text-sm"
              >
                <option value="9:16">9:16 (Shorts)</option>
                <option value="16:9">16:9 (Landscape)</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-sm font-medium text-slate-700 dark:text-slate-300">
                Script (Engels verhaal)
              </span>
              <textarea
                rows={7}
                value={draftScript}
                onChange={(e) => setDraftScript(e.target.value)}
                placeholder="A king wanted to crush his enemies. So he gave them everything..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-[#F4E34A]"
              />
            </label>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="submit"
                className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 py-2 text-sm font-semibold inline-flex items-center gap-2"
              >
                <Plus className="h-4 w-4" />
                Opslaan als concept
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('videos')}
                className="min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-4 py-2 text-sm font-medium"
              >
                Annuleren
              </button>
            </div>
          </form>
        )}

        {activeTab === 'autopilot' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <h1 className="text-lg font-semibold text-slate-900 dark:text-white">Autopilot</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Automatische generatie en planning staan nog uit voor Untold_Reign tijdens deze testfase.
              Gebruik de handmatige test-workflow onder <strong>Setup</strong> om het eerste MP4-pakket te renderen.
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('setup')}
              className="min-h-[40px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Terminal className="h-3.5 w-3.5" />
              Open Setup
            </button>
          </div>
        )}

        {activeTab === 'post' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <h1 className="text-lg font-semibold text-slate-900 dark:text-white">Video posten</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Uploaden naar YouTube (met eigen <code>YOUTUBE_REFRESH_TOKEN_UNTOLD_REIGN</code>) staat in deze testversie bewust uit. Instagram blijft uit voor Untold_Reign.
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Download de gerenderde <code>final.mp4</code> via het GitHub Actions artifact om hem eerst zelf te beoordelen.
            </p>
          </div>
        )}

        {activeTab === 'setup' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-xl font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <FolderOpen className="h-5 w-5 text-slate-700 dark:text-[#F4E34A]" />
                Setup
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Alle stappen om de Untold_Reign testvideo te renderen en als MP4 te downloaden.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-slate-500 shrink-0" />
                    GitHub Actions test-workflow
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Start de workflow handmatig in GitHub Actions (<code className="font-mono text-xs">workflow_dispatch</code>). Er wordt niets geüpload en geen database gewijzigd.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyWorkflowPath}
                  className="min-h-[40px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] hover:opacity-90 px-4 py-2 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                >
                  {copiedWorkflowPath ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedWorkflowPath ? 'Pad gekopieerd' : 'Kopieer workflow-pad'}
                </button>
              </div>

              <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-600 dark:text-slate-400">
                <li>
                  Voeg in GitHub → Settings → Secrets and variables → Actions de secrets{' '}
                  <code className="font-mono">CF_ACCOUNT_ID</code> en{' '}
                  <code className="font-mono">CF_API_TOKEN</code> toe voor Cloudflare Workers AI.
                </li>
                <li>
                  Optioneel: zet één achtergrond-MP3 in{' '}
                  <code className="font-mono">channels/Untold_Reign/assets/music/</code> (zonder MP3 rendert de video zonder muziek).
                </li>
                <li>
                  Ga naar <strong>Actions</strong> → <strong>Untold_Reign Test Pipeline</strong> → klik op{' '}
                  <strong>Run workflow</strong>.
                </li>
                <li>
                  Download na afloop het artifact <strong>untold-reign-package</strong> met{' '}
                  <code className="font-mono">final.mp4</code>, alle PNG-afbeeldingen en{' '}
                  <code className="font-mono">scenes.json</code>.
                </li>
              </ol>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                Pijplijn-instellingen
              </h2>
              <ul className="space-y-1 text-xs font-mono text-slate-600 dark:text-slate-300">
                <li>• Beelden: @cf/black-forest-labs/flux-2-klein-4b (768×1344, KING &amp; MODERN_VIEWER ref &lt;512×512)</li>
                <li>• Video: 1080×1920, 30 fps, 2× upscale zoom, 0.4 s dissolve bij locatiewissel</li>
                <li>• Stem: en-US-AndrewNeural (rate -6%, pitch +0Hz, 3 retries)</li>
                <li>• Ondertitels: WordBoundary, 1 woord tegelijk, wit vet 44 px, midden (50%)</li>
                <li>• Audio: stem -16 LUFS, muziek -23 LUFS (ducking), eindmix -14 LUFS / -1 dB TP</li>
              </ul>
            </div>
          </div>
        )}

        {activeTab === 'detail' && selectedVideo && (
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div className="space-y-1">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {selectedVideo.status === 'draft'
                      ? 'Concept'
                      : selectedVideo.label || 'Historisch verhaal'}
                  </span>
                  <h1 className="text-xl font-semibold text-slate-900 dark:text-white">
                    {selectedVideo.title}
                  </h1>
                  {selectedVideo.historicalBasis && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      {selectedVideo.historicalBasis}
                    </p>
                  )}
                </div>
                <div className="text-xs font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  {selectedVideo.format} · {selectedVideo.durationSec}s
                </div>
              </div>

              {selectedVideo.sources && selectedVideo.sources.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {selectedVideo.sources.map((src, i) => (
                    <a
                      key={src}
                      href={src}
                      target="_blank"
                      rel="noreferrer"
                      className="min-h-[34px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1 text-xs font-medium text-slate-700 dark:text-slate-200"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>Bron {i + 1}</span>
                      <ExternalLink className="h-3 w-3 text-slate-400" />
                    </a>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                <h2 className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Volledig script
                </h2>
                <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                  {selectedVideo.script}
                </p>
              </div>
            </div>

            {selectedVideo.scenes && selectedVideo.scenes.length > 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800 overflow-hidden">
                <div className="px-5 py-3 bg-slate-50 dark:bg-slate-900/60 flex items-center justify-between gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  <span>Scènes ({selectedVideo.scenes.length})</span>
                  <span>Beeldprompts &amp; overgangen</span>
                </div>
                {selectedVideo.scenes.map((sc, idx) => {
                  const isCopied = copiedPromptId === sc.id;
                  const prevLoc =
                    idx > 0 ? selectedVideo.scenes![idx - 1].location : sc.location;
                  const trans =
                    idx === 0 ? 'start' : prevLoc !== sc.location ? '0.4s dissolve' : 'hard cut';
                  return (
                    <div key={sc.id} className="p-4 sm:p-5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          Scène {sc.id} · {sc.location}
                        </span>
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          {sc.duration.toFixed(1)}s · {sc.motion} · {trans}
                        </span>
                      </div>
                      <p className="text-sm text-slate-800 dark:text-slate-100">
                        “{sc.narration}”
                      </p>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 flex-1">
                          {sc.image_prompt}
                        </p>
                        <button
                          type="button"
                          onClick={() => handleCopyPrompt(sc.id, sc.image_prompt)}
                          className="min-h-[34px] rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 px-3 py-1 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          {isCopied ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          <span>{isCopied ? 'Gekopieerd' : 'Kopieer prompt'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
