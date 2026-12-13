/** Ported from src/lib/fiscalYear.ts — federal FY Oct 1 – Sep 30. */

export function fiscalYearRange(year: number): { start: string; end: string } {
  return { start: `${year - 1}-10-01`, end: `${year}-09-30` };
}

export function isInFiscalYear(
  date: string | null | undefined,
  year: number
): boolean {
  if (!date) return false;
  const day = date.slice(0, 10);
  const { start, end } = fiscalYearRange(year);
  return day >= start && day <= end;
}

/** Human-readable FY note for tool meta. */
export function fiscalYearNote(year?: number | null): string {
  if (year) {
    const { start, end } = fiscalYearRange(year);
    return `Federal fiscal year FY${year} = decision dates ${start} through ${end} (not calendar year).`;
  }
  return 'Federal fiscal year runs Oct 1 – Sep 30. Tool year filters use fiscal-year labels (e.g. FY2026 = 2025-10-01 … 2026-09-30).';
}
