import { createClient, type SupabaseClient } from '@supabase/supabase-js';

function readEnv(name: string): string {
  const value = process.env[name];
  return typeof value === 'string' ? value.trim() : '';
}

/** Prefer SUPABASE_*; fall back to CRA REACT_APP_* for local smoke against the site env. */
export function resolveSupabaseConfig(): { url: string; anonKey: string } {
  const url =
    readEnv('SUPABASE_URL') || readEnv('REACT_APP_SUPABASE_URL');
  const anonKey =
    readEnv('SUPABASE_ANON_KEY') || readEnv('REACT_APP_SUPABASE_ANON_KEY');
  return { url, anonKey };
}

export function validateConfig(url: string, key: string): string | null {
  if (!url || !key) {
    return 'SUPABASE_URL and SUPABASE_ANON_KEY (or REACT_APP_* equivalents) are required.';
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return `SUPABASE_URL is not a valid URL: "${url}".`;
  }
  const isLocalhost =
    parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !isLocalhost) {
    return 'SUPABASE_URL must use https.';
  }
  return null;
}

let cachedClient: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (cachedClient) return cachedClient;
  const { url, anonKey } = resolveSupabaseConfig();
  const err = validateConfig(url, anonKey);
  if (err) {
    throw new Error(err);
  }
  cachedClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedClient;
}

export function escapeLike(value: string): string {
  return value.replace(/[%_\\]/g, '\\$&');
}

export const MAX_PLAUSIBLE_ANNUAL_WAGE = 1_000_000;
export const SEARCH_RETRY_DELAY_MS = 800;
export const DEFAULT_LIMIT = 20;
export const HARD_LIMIT = 50;

export function clampLimit(limit?: number | null): number {
  if (limit == null || Number.isNaN(limit)) return DEFAULT_LIMIT;
  return Math.max(1, Math.min(HARD_LIMIT, Math.floor(limit)));
}

export interface JobsCursor {
  wageAnnualFrom: number | null;
  caseNumber: string;
}

export interface LcaData {
  case_number: string;
  case_status: string | null;
  received_date: string | null;
  decision_date: string | null;
  job_title: string | null;
  soc_title: string | null;
  full_time_position: string | null;
  employer_name: string | null;
  employer_city: string | null;
  prevailing_wage: number | null;
  pw_unit_of_pay: string | null;
  pw_wage_level: string | null;
  worksite_city: string | null;
  wage_rate_of_pay_from: number | null;
  wage_rate_of_pay_to: number | null;
  wage_unit_of_pay: string | null;
  wage_annual_from: number | null;
  wage_annual_to: number | null;
  visa_class: string | null;
}

interface PostgrestResult<T> {
  data: T[] | null;
  error: { code?: string | null; message?: string } | null;
  status: number;
  count?: number | null;
}

export function isRetryablePostgrestFailure(
  status: number | undefined,
  error: { code?: string | null } | null
): boolean {
  if (error && error.code === '57014') return true;
  return typeof status === 'number' && status >= 500 && status <= 599;
}

export function isRetryableThrownError(thrown: unknown): boolean {
  if (thrown && typeof thrown === 'object') {
    const err = thrown as { code?: unknown; message?: unknown };
    if (err.code === '57014') return true;
    if (
      typeof err.message === 'string' &&
      err.message.includes('statement timeout')
    ) {
      return true;
    }
  }
  return false;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function runQueryWithOneRetry<T>(
  buildQuery: () => PromiseLike<PostgrestResult<T>>
): Promise<PostgrestResult<T>> {
  let first: PostgrestResult<T>;
  try {
    first = await buildQuery();
  } catch (thrown) {
    if (!isRetryableThrownError(thrown)) throw thrown;
    await sleep(SEARCH_RETRY_DELAY_MS);
    return await buildQuery();
  }
  if (!first.error) return first;
  if (!isRetryablePostgrestFailure(first.status, first.error)) {
    throw first.error;
  }
  await sleep(SEARCH_RETRY_DELAY_MS);
  const second = await buildQuery();
  if (second.error) throw second.error;
  return second;
}

export function sortJobsByWageDesc<
  T extends { wage_annual_from: number | null; case_number: string },
>(jobs: T[]): T[] {
  return [...jobs].sort((a, b) => {
    const wageA = a.wage_annual_from;
    const wageB = b.wage_annual_from;
    if (wageA === null && wageB === null) {
      return b.case_number.localeCompare(a.case_number);
    }
    if (wageA === null) return 1;
    if (wageB === null) return -1;
    return wageB - wageA || b.case_number.localeCompare(a.case_number);
  });
}
