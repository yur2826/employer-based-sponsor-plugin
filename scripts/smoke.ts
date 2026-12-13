/**
 * Dry-run one LCA employer search against live Supabase when env is present.
 *
 * Usage (from employer-based-sponsor-plugin/):
 *   cp .env.example .env   # fill anon key, or export SUPABASE_* / REACT_APP_*
 *   npm install && npm run smoke
 *
 * Also loads ../.env from the CRA app if present (never committed).
 */
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config as loadEnv } from 'dotenv';

const here = dirname(fileURLToPath(import.meta.url));
const pluginRoot = resolve(here, '..');
const craEnv = resolve(pluginRoot, '..', '.env');

loadEnv({ path: resolve(pluginRoot, '.env') });
if (existsSync(craEnv)) {
  loadEnv({ path: craEnv, override: false });
}

async function main(): Promise<void> {
  const { resolveSupabaseConfig, validateConfig } = await import(
    '../src/client/supabase.js'
  );
  const { searchEmployers, searchLcaFilings } = await import(
    '../src/client/lca.js'
  );

  const { url, anonKey } = resolveSupabaseConfig();
  const err = validateConfig(url, anonKey);
  if (err) {
    console.error('Smoke skipped: missing Supabase config.');
    console.error(err);
    console.error(
      'Set SUPABASE_URL + SUPABASE_ANON_KEY (or REACT_APP_*) in employer-based-sponsor-plugin/.env or the CRA ../.env'
    );
    process.exitCode = 2;
    return;
  }

  console.log('Smoke: search_employers("Apple")…');
  const employers = await searchEmployers('Apple', 5);
  console.log(JSON.stringify(employers, null, 2));

  console.log('Smoke: search_lca_filings Apple / Software Engineer / FY2026…');
  const filings = await searchLcaFilings({
    employer: 'Apple',
    job_title: 'Software Engineer',
    year: 2026,
    limit: 3,
  });
  console.log(
    JSON.stringify(
      {
        count: filings.filings.length,
        sample: filings.filings,
        pagination: filings.pagination,
      },
      null,
      2
    )
  );
  console.log('Smoke OK');
}

main().catch((e) => {
  console.error('Smoke failed:', e);
  process.exitCode = 1;
});
