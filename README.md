# employer-based-sponsor-plugin

Cursor / Grok **Agent Plugin** that exposes **employer-based** DOL sponsor data through an MCP server and skills.

**MVP scope: LCA + PERM only.** Sources are DOL OFLC LCA (H-1B / H-1B1 / E-3) and PERM disclosure tables already loaded for [h1bcompany.com](https://www.h1bcompany.com). **USCIS Employer Data Hub is out of scope** for this pass (no approvals/denials ingest). Read-only Supabase **anon key**; no ETL rebuild.

## Layout

```
. (repo root)
├── plugin.json                 # Agent Plugins manifest (name: employer-based-sponsor-plugin)
├── mcp.json                    # stdio MCP → node ./dist/index.js (local install)
├── mcp.remote.example.json     # streamable-http placeholder for Cloud Run URL
├── Dockerfile                  # Cloud Run image (HTTP entry)
├── docs/CLOUD_RUN.md           # gcloud build/deploy steps
├── README.md
├── assets/logo.svg
├── package.json                # MCP server package
├── src/
│   ├── index.ts                # stdio entry
│   ├── http.ts                 # Streamable HTTP entry (Cloud Run)
│   ├── createServer.ts         # shared tool registrations
│   └── client/                 # query helpers
├── skills/
│   ├── get-started/
│   ├── h1b-sponsor-lookup/     # LCA employer lookup (skill id; topic is H-1B LCA)
│   ├── h1b-top-sponsors/
│   ├── green-card-perm/
│   └── references/data-caveats.md
└── scripts/smoke.ts
```

This is the standalone public marketplace repo (`yur2826/employer-based-sponsor-plugin`), extracted from the WageWise / h1bcompany.com app repo. Plugin files live at the repo root (`plugin.json`, `mcp.json`, `skills/`, `src/`) per marketplace layout. **Deploy the remote MCP from THIS repo** to Cloud Run (see Deploy below); there is no website code here.

## MCP tools (read-only)

| Tool | Purpose |
| --- | --- |
| `search_employers` | Employer name candidates from `lca_data` |
| `search_lca_filings` | Paginated LCA rows (employer, title, city, FY, min salary) |
| `top_employers_for_role` | Wraps RPC `get_resume_targets` (FY2026) |
| `get_employer_perm_summary` | PERM counts / median / recent cases |
| `search_perm_filings` | PERM search; `available: false` if unloaded |
| `get_data_freshness` | Best-effort row counts + decision-date extremes |

Every response includes `meta`: sources, fiscal-year note, and caveats (LCA ≠ USCIS approval; historical only; not legal advice). There are **no USCIS tools** in this MVP.

## Environment

```bash
cp .env.example .env
# set SUPABASE_URL + SUPABASE_ANON_KEY (anon only — never service-role)
```

`REACT_APP_SUPABASE_URL` / `REACT_APP_SUPABASE_ANON_KEY` are also accepted as aliases for local smoke. Never commit `.env` or a service-role key.

## Run the MCP server locally (stdio)

```bash
npm install
npm run build
export SUPABASE_URL=... SUPABASE_ANON_KEY=...
node dist/index.js   # stdio transport — Cursor/MCP host attaches stdin/stdout
```

Dev without build:

```bash
npm run dev   # tsx src/index.ts
```

Smoke (one dry query; skips with exit 2 if no keys):

```bash
npm run smoke
```

### Wire into Cursor / Claude Desktop (stdio)

Point an MCP host at the built entry, with env set by the host (do not commit secrets):

```json
{
  "mcpServers": {
    "employer-based-sponsors": {
      "command": "node",
      "args": ["/absolute/path/to/employer-based-sponsor-plugin/dist/index.js"],
      "env": {
        "SUPABASE_URL": "https://chgqryntjoxpikmyeqgw.supabase.co",
        "SUPABASE_ANON_KEY": "<anon-key>"
      }
    }
  }
}
```

Plugin install uses `mcp.json` at this folder root (`cwd`: `${CURSOR_PLUGIN_ROOT}`). Set `SUPABASE_URL` / `SUPABASE_ANON_KEY` in the host’s plugin/MCP secret config (Agent Plugins inherit env; the optional `.cursor-plugin/plugin.json` declares the same names as Cursor variables so installers can fill them without committing secrets).

## Remote Streamable HTTP (Cloud Run)

Same tools as stdio, served over **Streamable HTTP** at `/mcp` (stateless, Cloud Run–friendly). Health: `GET /health`.

Local HTTP:

```bash
npm run build && npm run start:http
# → http://127.0.0.1:8080/mcp
```

Deploy steps (region suggestion **`us-east1`**): see **[docs/CLOUD_RUN.md](./docs/CLOUD_RUN.md)**. Do not commit secrets; set `SUPABASE_URL` + `SUPABASE_ANON_KEY` on the Cloud Run service.

After deploy, copy `mcp.remote.example.json` — the target remote URL is the custom domain:

```json
{
  "mcpServers": {
    "employer-based-sponsors": {
      "type": "streamable-http",
      "url": "https://mcp.h1bcompany.com/mcp"
    }
  }
}
```

Target in-repo: `https://mcp.h1bcompany.com/mcp` (until DNS/TLS provision, use the `*.run.app` service URL + `/mcp`). One-command deploy: `PROJECT_ID=<your-project> ./scripts/deploy-cloud-run.sh` — see `docs/CLOUD_RUN.md`.

## Skills

- **get-started** — capabilities, LCA+PERM-only scope, tool order
- **h1b-sponsor-lookup** — does company X appear in LCA?
- **h1b-top-sponsors** — top employers for a role (LCA)
- **green-card-perm** — PERM summary / search

Shared caveats: `skills/references/data-caveats.md`.

## Guardrails

- Not legal advice; never predict future sponsorship.
- Keep LCA and PERM measures separate; do not invent USCIS approval counts.
- Fiscal year = federal FY (Oct 1 – Sep 30).

## Deploy (Cloud Run, from this repo)

```bash
export PROJECT_ID=<your-gcp-project-id>   # billing-enabled; no default is invented
export SUPABASE_ANON_KEY=<anon key>       # first run only; stored in Secret Manager
./scripts/deploy-cloud-run.sh
# -> https://mcp.h1bcompany.com/mcp  (fallback: the *.run.app URL the script prints)
```

Full guide: [docs/CLOUD_RUN.md](./docs/CLOUD_RUN.md). Preferred public MCP URL: `https://mcp.h1bcompany.com/mcp`. `GET /health` answers without Supabase keys (probes/smoke); MCP tools require `SUPABASE_URL` + anon key at runtime.

## Caveats

- LCA filing ≠ USCIS approval; PERM filing ≠ green-card approval. Historical disclosure data only; not legal advice; never predict future sponsorship.
- Data sources: DOL OFLC LCA + PERM disclosure tables served read-only via Supabase anon key. No USCIS data in this MVP.

## Relation to the WageWise app

Query helpers were ported from the WageWise CRA app (`yur2826/job-search-app`). That website is not included in this repo.
