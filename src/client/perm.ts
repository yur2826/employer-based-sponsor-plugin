import { employerMatchTerm } from './employerName.js';
import { fiscalYearRange } from './fiscalYear.js';
import {
  clampLimit,
  escapeLike,
  getSupabase,
  JobsCursor,
  MAX_PLAUSIBLE_ANNUAL_WAGE,
  runQueryWithOneRetry,
  sortJobsByWageDesc,
} from './supabase.js';

export interface PermData {
  case_number: string;
  case_status: string | null;
  received_date: string | null;
  decision_date: string | null;
  occupation_type: string | null;
  employer_name: string | null;
  employer_city: string | null;
  employer_state: string | null;
  job_title: string | null;
  pwd_soc_code: string | null;
  pwd_soc_title: string | null;
  wage_annual_from: number | null;
  wage_unit_of_pay: string | null;
  worksite_city: string | null;
  worksite_state: string | null;
}

export function isPermTableMissingError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; status?: unknown };
  return e.code === 'PGRST205' || e.code === '42P01' || e.status === 404;
}

let permLoadedCache: boolean | null = null;

export async function isPermDataLoaded(): Promise<boolean> {
  if (permLoadedCache) return true;
  try {
    const supabase = getSupabase();
    const result = await runQueryWithOneRetry(() =>
      supabase.from('perm_data').select('*', { count: 'exact', head: true })
    );
    const loaded = (result.count ?? 0) > 0;
    if (loaded) permLoadedCache = true;
    return loaded;
  } catch {
    return true;
  }
}

export interface CompactPermFiling {
  case_number: string;
  employer_name: string | null;
  job_title: string | null;
  worksite_city: string | null;
  worksite_state: string | null;
  wage_annual_from: number | null;
  case_status: string | null;
  decision_date: string | null;
}

function toCompact(row: PermData): CompactPermFiling {
  return {
    case_number: row.case_number,
    employer_name: row.employer_name,
    job_title: row.job_title,
    worksite_city: row.worksite_city,
    worksite_state: row.worksite_state,
    wage_annual_from: row.wage_annual_from,
    case_status: row.case_status,
    decision_date: row.decision_date,
  };
}

export interface SearchPermArgs {
  employer?: string | null;
  job_title?: string | null;
  city?: string | null;
  year?: number | null;
  min_salary?: number | null;
  limit?: number | null;
  offset?: number | null;
  cursor?: JobsCursor | null;
}

export async function searchPermFilings(args: SearchPermArgs): Promise<{
  available: boolean;
  filings: CompactPermFiling[];
  pagination: {
    limit: number;
    offset: number | null;
    next_cursor: JobsCursor | null;
    mode: 'offset' | 'cursor';
  };
}> {
  const limit = clampLimit(args.limit);
  const empty = {
    available: false,
    filings: [] as CompactPermFiling[],
    pagination: {
      limit,
      offset: null as number | null,
      next_cursor: null as JobsCursor | null,
      mode: 'offset' as const,
    },
  };

  try {
    const supabase = getSupabase();
    const offset = Math.max(0, Math.floor(args.offset ?? 0));
    const employerName = args.employer?.trim() || '';
    const position = args.job_title?.trim() || '';
    const city = args.city?.trim() || '';
    const year = args.year ?? null;
    const minSalary = args.min_salary ?? null;
    const cursor = args.cursor ?? null;
    const hasTextFilter = Boolean(employerName || position || city);

    if (hasTextFilter) {
      const buildQuery = () => {
        let query = supabase.from('perm_data').select('*');
        if (employerName) {
          query = query.ilike(
            'employer_name',
            `%${escapeLike(employerMatchTerm(employerName))}%`
          );
        }
        if (position) {
          query = query.ilike('job_title', `%${escapeLike(position)}%`);
        }
        if (city) {
          query = query.ilike('worksite_city', `%${escapeLike(city)}%`);
        }
        if (year) {
          const { start, end } = fiscalYearRange(year);
          query = query.gte('decision_date', start).lte('decision_date', end);
        }
        if (minSalary) {
          query = query.gte('wage_annual_from', minSalary);
        }
        query = query.or(
          `wage_annual_from.lte.${MAX_PLAUSIBLE_ANNUAL_WAGE},wage_annual_from.is.null`
        );
        if (offset > 0) {
          return query.range(offset, offset + limit - 1);
        }
        return query.limit(limit);
      };
      const result = await runQueryWithOneRetry(buildQuery);
      const jobs = sortJobsByWageDesc((result.data as PermData[]) || []);
      if (jobs.length === 0) {
        return {
          available: await isPermDataLoaded(),
          filings: [],
          pagination: {
            limit,
            offset,
            next_cursor: null,
            mode: 'offset',
          },
        };
      }
      return {
        available: true,
        filings: jobs.map(toCompact),
        pagination: {
          limit,
          offset,
          next_cursor: null,
          mode: 'offset',
        },
      };
    }

    const buildQuery = () => {
      let query = supabase
        .from('perm_data')
        .select('*')
        .or(
          `wage_annual_from.lte.${MAX_PLAUSIBLE_ANNUAL_WAGE},wage_annual_from.is.null`
        )
        .order('wage_annual_from', { ascending: false, nullsFirst: false })
        .order('case_number', { ascending: false })
        .limit(limit);
      if (employerName) {
        query = query.ilike(
          'employer_name',
          `%${escapeLike(employerMatchTerm(employerName))}%`
        );
      }
      if (position) {
        query = query.ilike('job_title', `%${escapeLike(position)}%`);
      }
      if (city) {
        query = query.ilike('worksite_city', `%${escapeLike(city)}%`);
      }
      if (year) {
        const { start, end } = fiscalYearRange(year);
        query = query.gte('decision_date', start).lte('decision_date', end);
      }
      if (minSalary) {
        query = query.gte('wage_annual_from', minSalary);
      }
      if (cursor !== null) {
        if (cursor.wageAnnualFrom !== null) {
          const safeCase = cursor.caseNumber
            .replace(/\\/g, '\\\\')
            .replace(/,/g, '\\,');
          const cursorCondition = `wage_annual_from.lt.${cursor.wageAnnualFrom},and(wage_annual_from.eq.${cursor.wageAnnualFrom},case_number.lt.${safeCase}),wage_annual_from.is.null`;
          query = query.or(cursorCondition);
        } else {
          query = query
            .is('wage_annual_from', null)
            .lt('case_number', cursor.caseNumber);
        }
      }
      return query;
    };

    const result = await runQueryWithOneRetry(buildQuery);
    const jobs = (result.data as PermData[]) || [];
    if (jobs.length === 0) {
      return {
        available: await isPermDataLoaded(),
        filings: [],
        pagination: {
          limit,
          offset: null,
          next_cursor: null,
          mode: 'cursor',
        },
      };
    }
    const last = jobs[jobs.length - 1];
    return {
      available: true,
      filings: jobs.map(toCompact),
      pagination: {
        limit,
        offset: null,
        next_cursor:
          jobs.length === limit
            ? {
                wageAnnualFrom: last.wage_annual_from,
                caseNumber: last.case_number,
              }
            : null,
        mode: 'cursor',
      },
    };
  } catch (err) {
    if (isPermTableMissingError(err)) {
      return empty;
    }
    return empty;
  }
}

export interface PermCompanySummary {
  available: boolean;
  employer: string;
  year: number | null;
  total_filings: number;
  certified_filings: number;
  median_wage: number | null;
  recent_cases: CompactPermFiling[];
}

const EMPTY_SUMMARY = (
  employer: string,
  year: number | null
): PermCompanySummary => ({
  available: false,
  employer,
  year,
  total_filings: 0,
  certified_filings: 0,
  median_wage: null,
  recent_cases: [],
});

async function countPermRows({
  term,
  year,
  status,
  wageCapped,
}: {
  term: string;
  year: number | null;
  status?: string;
  wageCapped?: boolean;
}): Promise<number> {
  const supabase = getSupabase();
  let query = supabase
    .from('perm_data')
    .select('*', { count: 'exact', head: true })
    .ilike('employer_name', `%${escapeLike(term)}%`);
  if (year) {
    const { start, end } = fiscalYearRange(year);
    query = query.gte('decision_date', start).lte('decision_date', end);
  }
  if (status) {
    query = query.eq('case_status', status);
  }
  if (wageCapped) {
    query = query
      .not('wage_annual_from', 'is', null)
      .lte('wage_annual_from', MAX_PLAUSIBLE_ANNUAL_WAGE);
  }
  const result = await runQueryWithOneRetry(() => query);
  return result.count ?? 0;
}

export async function fetchPermCompanySummary(
  employerName: string,
  year: number | null = 2026
): Promise<PermCompanySummary> {
  const employer = employerName.trim();
  if (!employer) return EMPTY_SUMMARY(employer, year);

  try {
    const supabase = getSupabase();
    const term = employerMatchTerm(employer);
    const [totalFilings, certifiedFilings, wagedCount] = await Promise.all([
      countPermRows({ term, year }),
      countPermRows({ term, year, status: 'Certified' }),
      countPermRows({ term, year, wageCapped: true }),
    ]);

    if (totalFilings === 0 && !(await isPermDataLoaded())) {
      return EMPTY_SUMMARY(employer, year);
    }

    let medianWage: number | null = null;
    if (wagedCount > 0) {
      const medianOffset = Math.floor(wagedCount / 2);
      const buildMedianQuery = () => {
        let query = supabase
          .from('perm_data')
          .select('wage_annual_from')
          .ilike('employer_name', `%${escapeLike(term)}%`)
          .not('wage_annual_from', 'is', null)
          .lte('wage_annual_from', MAX_PLAUSIBLE_ANNUAL_WAGE)
          .order('wage_annual_from', { ascending: true, nullsFirst: false })
          .range(medianOffset, medianOffset);
        if (year) {
          const { start, end } = fiscalYearRange(year);
          query = query.gte('decision_date', start).lte('decision_date', end);
        }
        return query;
      };
      const medianResult = await runQueryWithOneRetry(buildMedianQuery);
      const row = (medianResult.data as PermData[] | null)?.[0];
      medianWage = row?.wage_annual_from ?? null;
    }

    const buildRecentQuery = () => {
      let query = supabase
        .from('perm_data')
        .select(
          'case_number,case_status,decision_date,employer_name,job_title,worksite_city,worksite_state,wage_annual_from'
        )
        .ilike('employer_name', `%${escapeLike(term)}%`)
        .order('decision_date', { ascending: false })
        .limit(5);
      if (year) {
        const { start, end } = fiscalYearRange(year);
        query = query.gte('decision_date', start).lte('decision_date', end);
      }
      return query;
    };
    const recentResult = await runQueryWithOneRetry(buildRecentQuery);

    return {
      available: true,
      employer,
      year,
      total_filings: totalFilings,
      certified_filings: certifiedFilings,
      median_wage: medianWage,
      recent_cases: ((recentResult.data as PermData[]) || []).map(toCompact),
    };
  } catch {
    return EMPTY_SUMMARY(employer, year);
  }
}
