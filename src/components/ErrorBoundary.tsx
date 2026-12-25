import { Component, ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export default class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'Onbekende laadfout.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Studio render error:', error, info.componentStack);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetLocal = () => {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('seriestudio_') || k.startsWith('sb-'))) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k));
    } catch {
      /* opslag niet beschikbaar */
    }
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-sm">
            <h1 className="text-lg font-semibold">Er ging iets mis bij het laden</h1>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              De studio kon dit scherm niet weergeven. Herlaad de pagina of wis opgeslagen browserdata om opnieuw te starten.
            </p>
            <p className="rounded-xl bg-slate-100 dark:bg-slate-800 px-3 py-2 font-mono text-xs text-slate-700 dark:text-slate-200 break-words">
              {this.state.message}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="min-h-[40px] rounded-xl bg-slate-900 dark:bg-[#F4E34A] text-white dark:text-[#07080c] px-4 text-sm font-semibold"
              >
                Opnieuw laden
              </button>
              <button
                type="button"
                onClick={this.handleResetLocal}
                className="min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 px-4 text-sm font-medium text-slate-700 dark:text-slate-200"
              >
                Lokale cache resetten
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
