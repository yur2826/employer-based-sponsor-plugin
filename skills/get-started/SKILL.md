---
name: get-started
description: Introduce the employer-based-sponsor-plugin — LCA + PERM only scope, which MCP tools to use first, and hard guardrails. Use when the user asks what this plugin does, how to look up sponsors, or how to start.
---

# employer-based-sponsor-plugin — get started

## MVP scope

**LCA + PERM only** (DOL OFLC disclosures). **No USCIS** Employer Data Hub / petition approval counts in this plugin pass.

## What this plugin can do

Answer questions from **DOL public disclosure data** already loaded for [h1bcompany.com](https://www.h1bcompany.com):

- Which employers file **H-1B LCAs** for a role or city?
- Sample LCA case rows (title, wage, worksite, status, decision date).
- Top sponsors for a role (FY2026 aggregates).
- Whether an employer also appears in **PERM** (green-card labor cert) filings.

## What it cannot do

- Legal or immigration advice.
- Predict future sponsorship.
- USCIS petition approval/denial counts (out of scope for MVP).
- Case status for an individual worker.

## First questions to try

1. “Does Apple file H-1B LCAs? Show recent Software Engineer filings.”
2. “Top H-1B sponsors for Data Scientist in Seattle.”
3. “Does Google have PERM (green-card) filings in FY2026?”

## Tool order

1. `search_employers` — disambiguate the company name.
2. `search_lca_filings` or `top_employers_for_role` — LCA evidence.
3. `get_employer_perm_summary` / `search_perm_filings` — green-card labor cert (graceful if unavailable).
4. `get_data_freshness` — when the user asks how current the data is.

## Output rules

- Always repeat `meta.caveats` and the fiscal-year note from the tool response (see [data-caveats](../references/data-caveats.md)).
- Label every number as **LCA** or **PERM**, never a merged “sponsorships” total and never as USCIS approvals.
- Say **historical filings**, never “will sponsor.”
