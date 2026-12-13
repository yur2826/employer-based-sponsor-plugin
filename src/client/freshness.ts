import { fiscalYearRange } from './fiscalYear.js';
import { getSupabase, runQueryWithOneRetry } from './supabase.js';
import { isPermTableMissingError } from './perm.js';

export interface SourceFreshness {
  source: 'lca_data' | 'perm_data';
  available: boolean;
  approximate_row_count: number | null;
  latest_decision_date: string | null;
  earliest_decision_date: string | null;
  fy2026_window: { start: string; end: string };
  notes: string[];
}

export interface DataFreshness {
  checked_at: string;
  sources: SourceFreshness[];
  notes: string[];
}

async function probeTable(
  table: 'lca_data' | 'perm_data'
): Promise<SourceFreshness> {
  const fy = fiscalYearRange(2026);
  const base: SourceFreshness = {
    source: table,
    available: false,
    approximate_row_count: null,
    latest_decision_date: null,
    earliest_decision_date: null,
    fy2026_window: fy,
    notes: [],
  };

  try {
    const supabase = getSupabase();
    const countResult = await runQueryWithOneRetry(() =>
      supabase.from(table).select('*', { count: 'exact', head: true })
    );
    base.approximate_row_count = countResult.count ?? null;
    base.available = (countResult.count ?? 0) > 0;

    const latestResult = await runQueryWithOneRetry(() =>
      supabase
        .from(table)
        .select('decision_date')
        .not('decision_date', 'is', null)
        .order('decision_date', { ascending: false })
        .limit(1)
    );
    base.latest_decision_date =
      (latestResult.data as { decision_date: string | null }[] | null)?.[0]
        ?.decision_date ?? null;

    const earliestResult = await runQueryWithOneRetry(() =>
      supabase
        .from(table)
        .select('decision_date')
        .not('decision_date', 'is', null)
        .order('decision_date', { ascending: true })
        .limit(1)
    );
    base.earliest_decision_date =
      (earliestResult.data as { decision_date: string | null }[] | null)?.[0]
        ?.decision_date ?? null;

    if (!base.available) {
      base.notes.push(
        'Table reachable but empty — treat as not loaded yet.'
      );
    } else {
      base.notes.push(
        'Row count and date extremes are best-effort from PostgREST; ingest lineage (release file name) is not exposed via anon RLS.'
      );
    }
    return base;
  } catch (err) {
    if (isPermTableMissingError(err) || table === 'perm_data') {
      base.notes.push(
        'Table missing or unreachable; PERM tools return available: false.'
      );
      return base;
    }
    base.notes.push(
      err instanceof Error ? err.message : 'Probe failed unexpectedly.'
    );
    return base;
  }
}

/** Best-effort freshness: no ingest_runs access for anon. */
export async function getDataFreshness(): Promise<DataFreshness> {
  const [lca, perm] = await Promise.all([
    probeTable('lca_data'),
    probeTable('perm_data'),
  ]);
  return {
    checked_at: new Date().toISOString(),
    sources: [lca, perm],
    notes: [
      'ingest_runs is service-role only; this tool cannot report exact ingest timestamps.',
      'Compare latest_decision_date to DOL quarterly disclosure windows for a rough coverage check.',
    ],
  };
}
