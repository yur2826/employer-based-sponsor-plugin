import { normalizeEmployerName } from './employerName.js';
import { fiscalYearRange } from './fiscalYear.js';
import {
  escapeLike,
  getSupabase,
  isRetryablePostgrestFailure,
  MAX_PLAUSIBLE_ANNUAL_WAGE,
  SEARCH_RETRY_DELAY_MS,
} from './supabase.js';

export interface ResumeTarget {
  company_name: string;
  filings: number;
  median_wage: number | null;
}

export interface ResumeTargetsResult {
  role: string;
  city: string | null;
  min_wage: number | null;
  fiscal_year: number;
  targets: ResumeTarget[];
  sampled_rows: number;
  sampled: boolean;
  path: 'rpc' | 'direct';
}

export const RESUME_TARGETS_ROW_CAP = 1000;
const FY = 2026;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? Math.round(sorted[mid])
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function groupResumeTargets(
  rows: { employer_name: string | null; wage_annual_from: number | null }[]
): ResumeTarget[] {
  const byEmployer = new Map<
    string,
    { filings: number; wages: number[]; spellings: Map<string, number> }
  >();
  for (const row of rows) {
    const raw = (row.employer_name ?? '').trim();
    if (!raw) continue;
    const key = normalizeEmployerName(raw);
    if (!key) continue;
    const entry = byEmployer.get(key) ?? {
      filings: 0,
      wages: [],
      spellings: new Map<string, number>(),
    };
    entry.filings += 1;
    entry.spellings.set(raw, (entry.spellings.get(raw) ?? 0) + 1);
    const wage = row.wage_annual_from;
    if (wage !== null && wage > 0 && wage <= MAX_PLAUSIBLE_ANNUAL_WAGE) {
      entry.wages.push(wage);
    }
    byEmployer.set(key, entry);
  }
  const displaySpelling = (spellings: Map<string, number>): string => {
    let best: string | null = null;
    let bestCount = -1;
    for (const [spelling, count] of Array.from(spellings.entries())) {
      if (
        count > bestCount ||
        (count === bestCount && (best === null || spelling < best))
      ) {
        best = spelling;
        bestCount = count;
      }
    }
    return best ?? '';
  };
  return Array.from(byEmployer.entries())
    .map(([_, { filings, wages, spellings }]) => ({
      company_name: displaySpelling(spellings),
      filings,
      median_wage: median(wages),
    }))
    .sort(
      (a, b) =>
        b.filings - a.filings ||
        (b.median_wage ?? -1) - (a.median_wage ?? -1) ||
        a.company_name.localeCompare(b.company_name)
    )
    .slice(0, 10);
}

interface RpcResumeTargetRow {
  employer_name: string | null;
  filings: number | string | null;
  median_wage: number | string | null;
}

async function fetchViaRpc(
  role: string,
  city: string | null,
  minWage: number | null
): Promise<ResumeTargetsResult | null> {
  const supabase = getSupabase();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data, error, status } = await supabase.rpc('get_resume_targets', {
      p_role: role,
      p_city: city,
      p_min_wage: minWage,
    });
    if (!error) {
      const rows = (data as RpcResumeTargetRow[] | null) ?? [];
      const targets: ResumeTarget[] = rows
        .filter((row) => (row.employer_name ?? '').trim())
        .map((row) => ({
          company_name: (row.employer_name as string).trim(),
          filings: Number(row.filings ?? 0),
          median_wage:
            row.median_wage === null
              ? null
              : Math.round(Number(row.median_wage)),
        }))
        .slice(0, 10);
      return {
        role,
        city,
        min_wage: minWage,
        fiscal_year: FY,
        targets,
        sampled_rows: targets.reduce((sum, t) => sum + t.filings, 0),
        sampled: false,
        path: 'rpc',
      };
    }
    if (attempt === 0 && isRetryablePostgrestFailure(status, error)) {
      await sleep(SEARCH_RETRY_DELAY_MS);
      continue;
    }
    return null;
  }
  return null;
}

async function fetchViaDirectQuery(
  role: string,
  city: string | null,
  minWage: number | null
): Promise<ResumeTargetsResult | null> {
  const supabase = getSupabase();
  const { start: fyStart, end: fyEnd } = fiscalYearRange(FY);
  const buildQuery = () => {
    let query = supabase
      .from('lca_data')
      .select('employer_name,wage_annual_from')
      .ilike('job_title', `%${escapeLike(role)}%`)
      .gte('decision_date', fyStart)
      .lte('decision_date', fyEnd)
      .or(
        `wage_annual_from.lte.${MAX_PLAUSIBLE_ANNUAL_WAGE},wage_annual_from.is.null`
      )
      .limit(RESUME_TARGETS_ROW_CAP);
    if (city) {
      query = query.ilike('worksite_city', `%${escapeLike(city)}%`);
    }
    if (minWage) {
      query = query.gte('wage_annual_from', minWage);
    }
    return query;
  };

  type Row = {
    employer_name: string | null;
    wage_annual_from: number | null;
  };
  let rows: Row[] | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data, error, status } = await buildQuery();
    if (!error) {
      rows = (data as Row[] | null) ?? [];
      break;
    }
    if (attempt === 0 && isRetryablePostgrestFailure(status, error)) {
      await sleep(SEARCH_RETRY_DELAY_MS);
      continue;
    }
    return null;
  }
  if (rows === null) return null;
  return {
    role,
    city,
    min_wage: minWage,
    fiscal_year: FY,
    targets: groupResumeTargets(rows),
    sampled_rows: rows.length,
    sampled: rows.length >= RESUME_TARGETS_ROW_CAP,
    path: 'direct',
  };
}

export async function fetchTopEmployersForRole(
  role: string,
  options: { city?: string | null; min_wage?: number | null } = {}
): Promise<ResumeTargetsResult | null> {
  const trimmedRole = (role || '').trim();
  if (!trimmedRole) return null;
  const city = options.city?.trim() || null;
  const minWage = options.min_wage ?? null;

  const rpcResult = await fetchViaRpc(trimmedRole, city, minWage);
  if (rpcResult !== null) return rpcResult;
  return fetchViaDirectQuery(trimmedRole, city, minWage);
}
