/** Ported from src/lib/employerName.ts — keep rules in sync with the CRA app. */

export function normalizeEmployerName(
  value: string | null | undefined
): string {
  if (!value) return '';
  return value
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\./g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeEmployerSearchTerm(
  value: string | null | undefined
): string {
  if (!value) return '';
  return value
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.,;:]+$/, '');
}

export function employerMatchTerm(
  value: string | null | undefined
): string {
  return normalizeEmployerSearchTerm(value) || (value || '').trim();
}
