# Data caveats (shared)

Cite these whenever reporting numbers from **employer-based-sponsor-plugin** tools.

## MVP scope

- **In scope:** DOL OFLC **LCA** (H-1B / H-1B1 / E-3) and **PERM** disclosure data.
- **Out of scope:** USCIS Employer Data Hub (petition approvals/denials). Do not invent USCIS counts.

## What the data is

- **LCA (Labor Condition Application):** DOL OFLC disclosure of H-1B / H-1B1 / E-3 filings. A certified LCA means the employer requested permission to hire for that position — **not** that USCIS approved a petition or that a worker was hired.
- **PERM:** DOL permanent labor certification (Form ETA-9089). **Certified** means DOL certified the labor application — **not** that a green card was issued.

## Fiscal year

- “Year” means the **federal fiscal year** (Oct 1 – Sep 30), not calendar year.
- Example: FY2026 = decision dates `2025-10-01` through `2026-09-30`.
- Always state the FY label and that basis next to counts.

## Guardrails

- **Not legal or immigration advice.** Point users to an immigration attorney or employer HR for case-specific questions.
- **Historical only.** Never predict whether a company will or will not sponsor in the future.
- Do not state current fee, lottery, or selection-rule details from memory — link to official USCIS pages instead.
- Employer names vary in filings (`Apple Inc.` vs `Apple Inc`). Prefer `search_employers` first, then use the returned display name.
- Keep **LCA certified** and **PERM certified** as separate measures — never merge into one “sponsorship” count.
- Live job openings (if ever added) are **not** the same as sponsorship history.

## Freshness

- `get_data_freshness` is best-effort (row counts + decision-date extremes). Exact ingest timestamps are not available via the public anon key.
- Prefer repeating `meta.caveats` and `meta.fiscal_year_note` from every tool response.
