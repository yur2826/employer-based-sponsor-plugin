import { employerMatchTerm, normalizeEmployerName } from './employerName.js';
import { fiscalYearRange } from './fiscalYear.js';
import {
  clampLimit,
  escapeLike,
  getSupabase,
  JobsCursor,
  LcaData,
  MAX_PLAUSIBLE_ANNUAL_WAGE,
  runQueryWithOneRetry,
  sortJobsByWageDesc,
} from './supabase.js';

export interface CompactFiling {
  case_number: string;
  employer_name: string | null;
  job_title: string | null;
  worksite_city: string | null;
  wage_annual_from: number | null;
  case_status: string | null;
  decision_date: string | null;
  visa_class: string | null;
  pw_wage_level: string | null;
}

export function toCompactFiling(row: LcaData): CompactFiling {
  return {
    case_number: row.case_number,
    employer_name: row.employer_name,
    job_title: row.job_title,
    worksite_city: row.worksite_city,
    wage_annual_from: row.wage_annual_from,
    case_status: row.case_status,
    decision_date: row.decision_date,
    visa_class: row.visa_class,
    pw_wage_level: row.pw_wage_level,
  };
}

export async function searchEmployers(
  query: string,
  limit = 10
): Promise<
  Array<{
    name: string;
    normalized_name: string;
    match_confidence: 'high' | 'partial';
  }>
> {
  const term = (query || '').trim();
  if (term.length < 2) return [];

  const supabase = getSupabase();
  const match = employerMatchTerm(term);
  const { data, error } = await supabase
    .from('lca_data')
    .select('employer_name')
    .ilike('employer_name', `${escapeLike(match)}%`)
    .not('employer_name', 'is', null)
    .limit(limit * 3)
    .order('employer_name');

  if (error) throw error;

  const seen = new Set<string>();
  const out: Array<{
    name: string;
    normalized_name: string;
    match_confidence: 'high' | 'partial';
  }> = [];

  for (const item of data ?? []) {
    const name = item.employer_name?.trim();
    if (!name) continue;
    const key = normalizeEmployerName(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const exactPrefix = name
      .toLowerCase()
      .startsWith(match.toLowerCase());
    out.push({
      name,
      normalized_name: key,
      match_confidence: exactPrefix ? 'high' : 'partial',
    });
    if (out.length >= limit) break;
  }
  return out;
}

export interface SearchLcaArgs {
  employer?: string | null;
  job_title?: string | null;
  city?: string | null;
  year?: number | null;
  min_salary?: number | null;
  limit?: number | null;
  offset?: number | null;
  cursor?: JobsCursor | null;
}

export async function searchLcaFilings(
  args: SearchLcaArgs
): Promise<{
  filings: CompactFiling[];
  pagination: {
    limit: number;
    offset: number | null;
    next_cursor: JobsCursor | null;
    mode: 'offset' | 'cursor';
  };
}> {
  const supabase = getSupabase();
  const limit = clampLimit(args.limit);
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
      let query = supabase.from('lca_data').select('*');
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
        query = query.range(offset, offset + limit - 1);
      } else {
        query = query.limit(limit);
      }
      return query;
    };

    const result = await runQueryWithOneRetry(buildQuery);
    const rows = sortJobsByWageDesc((result.data as LcaData[]) || []);
    return {
      filings: rows.map(toCompactFiling),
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
      .from('lca_data')
      .select('*')
      .order('wage_annual_from', { ascending: false, nullsFirst: false })
      .order('case_number', { ascending: false })
      .limit(limit)
      .or(
        `wage_annual_from.lte.${MAX_PLAUSIBLE_ANNUAL_WAGE},wage_annual_from.is.null`
      );

    if (minSalary) {
      query = query.gte('wage_annual_from', minSalary);
    }
    if (year) {
      const { start, end } = fiscalYearRange(year);
      query = query.gte('decision_date', start).lte('decision_date', end);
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
  const rows = (result.data as LcaData[]) || [];
  const last = rows[rows.length - 1];
  const nextCursor: JobsCursor | null =
    rows.length === limit && last
      ? {
          wageAnnualFrom: last.wage_annual_from,
          caseNumber: last.case_number,
        }
      : null;

  return {
    filings: rows.map(toCompactFiling),
    pagination: {
      limit,
      offset: null,
      next_cursor: nextCursor,
      mode: 'cursor',
    },
  };
}
