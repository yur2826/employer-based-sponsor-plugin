---
name: green-card-perm
description: Part of employer-based-sponsor-plugin (LCA+PERM MVP, no USCIS). Look up DOL PERM (permanent labor certification) filings for green-card sponsorship signals. Use when the user asks about green cards, PERM, or permanent sponsorship history for an employer.
---

# Green-card PERM lookup

## Scope

PERM only (plus LCA tools elsewhere in this plugin). No USCIS approval data.

## Workflow

1. Disambiguate with `search_employers` when the company name is ambiguous.
2. Call `get_employer_perm_summary` with `employer` and optional `year` (default FY2026).
3. If `available: false`, say PERM data is unavailable in this environment — **do not** invent zeros or claim the employer has no PERM history.
4. If available, report total filings, Certified count, median offered wage, and a few recent cases.
5. For more cases, call `search_perm_filings` with the same employer filters.

## Phrasing

- Say: “DOL PERM disclosures show… Certified labor certifications…”
- Do **not** say a green card was issued or that the employer will sponsor a green card.
- PERM Certified ≠ immigrant visa / green card approval.

## Guardrails

- Not legal advice ([data-caveats](../references/data-caveats.md)).
- Keep PERM numbers separate from LCA counts.
