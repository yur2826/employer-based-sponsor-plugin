---
name: h1b-top-sponsors
description: Part of employer-based-sponsor-plugin (LCA+PERM MVP, no USCIS). Rank employers that file the most H-1B LCAs for a role (optional city / min wage). Use when the user asks for top sponsors, best companies for a title, or resume target lists.
---

# Top H-1B LCA sponsors for a role

## Workflow

1. Clarify the **role / job title** (required). Optional: worksite city, minimum salary.
2. Call `top_employers_for_role` with `role`, optional `city`, optional `min_wage`.
3. Present the ranked list: company, filing count, median wage.
4. Note that the RPC currently aggregates **FY2026** only (hardcoded server-side).
5. If `sampled: true`, say the ranking is from a capped sample (RPC fallback).

## Optional drill-down

- For one employer on the list, call `search_lca_filings` with that employer + the same role/city to show example cases.

## Guardrails

- Historical LCA volume ≠ job offer likelihood.
- Never predict future sponsorship.
- Repeat fiscal-year note and caveats from `meta` ([data-caveats](../references/data-caveats.md)).
