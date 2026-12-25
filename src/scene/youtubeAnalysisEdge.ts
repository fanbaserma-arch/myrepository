export function isMissingEdgeFunctionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { name?: unknown; message?: unknown; status?: unknown; context?: { status?: unknown } };
  const status = typeof record.status === 'number'
    ? record.status
    : typeof record.context?.status === 'number'
      ? record.context.status
      : null;
  if (status === 404) return true;
  const name = typeof record.name === 'string' ? record.name : '';
  const msg = typeof record.message === 'string' ? record.message.toLowerCase() : '';
  return (
    name === 'FunctionsFetchError' ||
    msg.includes('failed to send a request to the edge function') ||
    msg.includes('requested function was not found') ||
    msg.includes('not found')
  );
}

export async function extractEdgeFunctionErrorMessage(
  err: unknown,
  data?: unknown,
): Promise<string | null> {
  if (data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string') {
    const direct = (data as { error: string }).error.trim();
    if (direct) return direct;
  }
  if (!err || typeof err !== 'object') return null;
  const ctx = (err as { context?: unknown }).context;
  if (ctx && typeof ctx === 'object' && typeof (ctx as { json?: unknown }).json === 'function') {
    try {
      const parsed = (await (ctx as { json: () => Promise<unknown> }).json()) as { error?: unknown } | null;
      if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        return parsed.error.trim();
      }
    } catch {
      /* geen JSON body */
    }
  }
  const msg = (err as { message?: unknown }).message;
  return typeof msg === 'string' && msg.trim() ? msg.trim() : null;
}

export function formatDirectAnalysisBanner(params: {
  count: number;
  apvCount: number;
  curveCount: number;
  analyticsWarning?: string | null;
}): string {
  if (params.count === 0) {
    return 'Directe Supabase-sync voltooid: geen Shorts gevonden op dit gekoppelde YouTube-kanaal.';
  }
  if (params.apvCount === 0) {
    const detail = params.analyticsWarning?.trim();
    if (detail) {
      return `Directe Supabase-sync voltooid (${params.count} Shorts), maar YouTube Studio gaf geen APV terug (${detail}).`;
    }
    return `Directe Supabase-sync voltooid (${params.count} Shorts), maar YouTube Studio had nog geen APV-cijfers klaar (bijv. nieuwe Shorts < 48 uur of 0 analytics-weergaven).`;
  }
  return `YouTube Studio-analyse direct ververst via Supabase: ${params.count} Shorts (${params.apvCount} met APV, ${params.curveCount} met retentiecurve) — scripttips zijn bijgewerkt.`;
}
