/**
 * Shared MCP server factory — tool registrations used by stdio and HTTP transports.
 *
 * MVP data scope: DOL LCA (H-1B) + PERM only. No USCIS Employer Data Hub.
 * Env: SUPABASE_URL + SUPABASE_ANON_KEY (or REACT_APP_* equivalents). Never service-role.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { getDataFreshness } from './client/freshness.js';
import { searchEmployers, searchLcaFilings } from './client/lca.js';
import {
  fetchPermCompanySummary,
  searchPermFilings,
} from './client/perm.js';
import { fetchTopEmployersForRole } from './client/resumeTargets.js';
import {
  resolveSupabaseConfig,
  validateConfig,
} from './client/supabase.js';
import { buildMeta, jsonResult, SOURCES } from './meta.js';

export const SERVER_NAME = 'employer-based-sponsors';
export const SERVER_VERSION = '0.1.0';

const cursorSchema = z
  .object({
    wageAnnualFrom: z.number().nullable(),
    caseNumber: z.string(),
  })
  .optional()
  .describe(
    'Compound salary cursor from a prior unfiltered page (wage_annual_from + case_number). Ignored when text filters are set.'
  );

export function assertConfig(): void {
  const { url, anonKey } = resolveSupabaseConfig();
  const err = validateConfig(url, anonKey);
  if (err) {
    throw new Error(err);
  }
}

/** Register all read-only LCA/PERM tools on a fresh McpServer instance. */
export function createSponsorServer(): McpServer {
  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION,
  });

  server.tool(
    'search_employers',
    'Read-only: suggest employer names from DOL LCA filings (disambiguation first step). Partial prefix match with normalized spelling variants.',
    {
      query: z
        .string()
        .min(2)
        .describe('Employer name fragment, e.g. "Apple" or "Google"'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(25)
        .optional()
        .describe('Max candidates (default 10)'),
    },
    async ({ query, limit }) => {
      assertConfig();
      const employers = await searchEmployers(query, limit ?? 10);
      return jsonResult({
        employers,
        meta: buildMeta({
          notes: [
            'Disambiguate before answering sponsorship questions. Prefer the canonical display name returned here for follow-up tools.',
          ],
        }),
      });
    }
  );

  server.tool(
    'search_lca_filings',
    'Read-only: search DOL LCA (H-1B) filings by employer, job title, worksite city, fiscal year, and min salary. Returns compact case rows — not USCIS approvals.',
    {
      employer: z.string().optional().describe('Employer name fragment'),
      job_title: z.string().optional().describe('Job title fragment'),
      city: z.string().optional().describe('Worksite city fragment'),
      year: z
        .number()
        .int()
        .optional()
        .describe('Federal fiscal year label, e.g. 2026'),
      min_salary: z
        .number()
        .optional()
        .describe('Minimum annual wage; excludes NULL wages when set'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .optional()
        .describe('Page size (default 20, max 50)'),
      offset: z
        .number()
        .int()
        .min(0)
        .optional()
        .describe('Offset for text-filtered searches'),
      cursor: cursorSchema,
    },
    async (args) => {
      assertConfig();
      const result = await searchLcaFilings(args);
      return jsonResult({
        ...result,
        meta: buildMeta({
          year: args.year ?? null,
          notes: [
            'Text-filtered pages use approximate offset pagination (no server ORDER BY to avoid timeouts).',
            'Annual wages over $1,000,000 are excluded as junk; NULL wages kept unless min_salary is set.',
          ],
        }),
      });
    }
  );

  server.tool(
    'top_employers_for_role',
    'Read-only: top LCA sponsors for a job title / role via get_resume_targets RPC (FY2026 hardcoded in SQL today). Optional city and min wage filters.',
    {
      role: z
        .string()
        .min(2)
        .describe('Job title / role fragment, e.g. "Software Engineer"'),
      city: z.string().optional().describe('Optional worksite city'),
      min_wage: z
        .number()
        .optional()
        .describe('Optional minimum annual wage filter'),
    },
    async ({ role, city, min_wage }) => {
      assertConfig();
      const result = await fetchTopEmployersForRole(role, { city, min_wage });
      if (!result) {
        return jsonResult({
          error: 'data_unavailable',
          message: 'Could not reach resume-targets data.',
          meta: buildMeta({ year: 2026 }),
        });
      }
      return jsonResult({
        ...result,
        meta: buildMeta({
          year: 2026,
          notes: [
            result.sampled
              ? 'Ranking came from a capped direct-query sample (RPC unavailable).'
              : 'Ranking aggregated via get_resume_targets (exact for matching FY2026 filings).',
            'RPC currently hardcodes FY2026; year is not a tool input yet.',
          ],
        }),
      });
    }
  );

  server.tool(
    'get_employer_perm_summary',
    'Read-only: PERM (green-card labor cert) summary for one employer — total filings, Certified count, median wage, 5 recent cases. Returns available:false if perm_data is missing.',
    {
      employer: z.string().min(2).describe('Employer name'),
      year: z
        .number()
        .int()
        .optional()
        .describe('Federal fiscal year (default 2026)'),
    },
    async ({ employer, year }) => {
      assertConfig();
      const fy = year ?? 2026;
      const summary = await fetchPermCompanySummary(employer, fy);
      return jsonResult({
        ...summary,
        meta: buildMeta({
          sources: [SOURCES.perm, SOURCES.site],
          year: fy,
          extraCaveats: [
            'PERM Certified means DOL certified the labor application — not that a green card was issued.',
          ],
          notes: summary.available
            ? undefined
            : [
                'perm_data unavailable or empty in this environment; do not treat as zero sponsorship.',
              ],
        }),
      });
    }
  );

  server.tool(
    'search_perm_filings',
    'Read-only: search DOL PERM filings with the same filter shape as LCA search. Graceful available:false when the table is missing or unloaded.',
    {
      employer: z.string().optional(),
      job_title: z.string().optional(),
      city: z.string().optional(),
      year: z.number().int().optional(),
      min_salary: z.number().optional(),
      limit: z.number().int().min(1).max(50).optional(),
      offset: z.number().int().min(0).optional(),
      cursor: cursorSchema,
    },
    async (args) => {
      assertConfig();
      const result = await searchPermFilings(args);
      return jsonResult({
        ...result,
        meta: buildMeta({
          sources: [SOURCES.perm, SOURCES.site],
          year: args.year ?? null,
          extraCaveats: [
            'PERM Certified ≠ green card issued. Pending cases are not in disclosure files.',
          ],
          notes: result.available
            ? undefined
            : [
                'PERM data unavailable here — say so; do not invent counts or claim the employer has zero PERM history.',
              ],
        }),
      });
    }
  );

  server.tool(
    'get_data_freshness',
    'Read-only best-effort freshness: row counts and decision-date extremes for lca_data and perm_data. ingest_runs is not readable with the anon key.',
    {},
    async () => {
      assertConfig();
      const freshness = await getDataFreshness();
      return jsonResult({
        ...freshness,
        meta: buildMeta({
          sources: [SOURCES.lca, SOURCES.perm, SOURCES.site],
          dataAsOf: freshness.checked_at,
        }),
      });
    }
  );

  return server;
}
