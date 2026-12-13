---
name: h1b-sponsor-lookup
description: Part of employer-based-sponsor-plugin (LCA+PERM MVP, no USCIS). Check whether a named US employer appears in DOL H-1B LCA filings and summarize sample cases. Use when the user asks if a company sponsors H-1B, wants an employer profile from LCA data, or asks for evidence filings.
---

# H-1B LCA sponsor lookup

## Workflow

1. Call `search_employers` with the user’s company string. If multiple candidates, ask which one (or pick the highest-confidence match and say so).
2. Call `search_lca_filings` with that employer name. Prefer a recent fiscal year (e.g. `year: 2026`) and a small `limit` (10–20).
3. Optionally filter by `job_title` or `city` if the user named a role or location.
4. Summarize: employer display name, number of rows returned (sample, not exhaustive total unless counted), example titles/cities/wages, and decision-date range in the sample.

## Phrasing

- Say: “In DOL LCA disclosures for FY…, [Employer] has filings such as…”
- Do **not** say: “approved X visas,” “will sponsor you,” or “guaranteed sponsorship.”
- LCA certified ≠ USCIS approved. Cite [data-caveats](../references/data-caveats.md).

## Ambiguity

- If `search_employers` returns weak or many matches, list candidates before answering.
- Spelling variants are common; use the tool’s returned `name` for follow-ups.
