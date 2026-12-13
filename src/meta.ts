import { fiscalYearNote } from './client/fiscalYear.js';

export const DEFAULT_CAVEATS = [
  'Not legal or immigration advice. For a specific case, consult an immigration attorney or the employer’s HR/immigration team.',
  'LCA (Labor Condition Application) filings are DOL disclosures of requested positions — not USCIS petition approvals or proof that a worker was hired.',
  'Data is historical only. Never predict whether an employer will or will not sponsor in the future.',
  'Employer name spellings vary in source filings; matches may include subsidiaries or similarly named entities.',
  'USCIS Employer Data Hub approvals/denials are out of scope for this MCP pass — counts here are DOL LCA/PERM only.',
] as const;

export const SOURCES = {
  lca: {
    name: 'DOL OFLC LCA disclosure (H-1B / H-1B1 / E-3)',
    url: 'https://www.dol.gov/agencies/eta/foreign-labor/performance',
  },
  perm: {
    name: 'DOL OFLC PERM disclosure',
    url: 'https://www.dol.gov/agencies/eta/foreign-labor/performance',
  },
  site: {
    name: 'h1bcompany.com (WageWise)',
    url: 'https://www.h1bcompany.com',
  },
} as const;

export interface ToolMeta {
  sources: Array<{ name: string; url: string }>;
  fiscal_year_note: string;
  caveats: string[];
  data_as_of?: string | null;
  notes?: string[];
}

export function buildMeta(opts?: {
  sources?: Array<{ name: string; url: string }>;
  year?: number | null;
  extraCaveats?: string[];
  notes?: string[];
  dataAsOf?: string | null;
}): ToolMeta {
  return {
    sources: opts?.sources ?? [SOURCES.lca, SOURCES.site],
    fiscal_year_note: fiscalYearNote(opts?.year),
    caveats: [...DEFAULT_CAVEATS, ...(opts?.extraCaveats ?? [])],
    data_as_of: opts?.dataAsOf ?? null,
    notes: opts?.notes,
  };
}

export function jsonResult(payload: unknown): {
  content: Array<{ type: 'text'; text: string }>;
} {
  return {
    content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
  };
}
