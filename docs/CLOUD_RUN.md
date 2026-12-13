# Deploy employer-based-sponsors MCP to GCP Cloud Run

Remote **Streamable HTTP** hosting for the MCP server. Local marketplace / Cursor plugin install continues to use **stdio** (`node dist/index.js`).

This guide does **not** deploy for you — run the commands in a project where you have `gcloud` credentials.

**Target MCP URL:** `https://mcp.h1bcompany.com/mcp` (custom domain mapped to the Cloud Run service below).

**Status (2026-12-13, America/New_York): NOT yet deployed live.** The agent VM had no `gcloud` CLI and no GCP credentials, and no GCP project ID has been supplied — nothing was deployed and no project ID was invented. Run the exact command below locally to go live.

## Quick deploy (idempotent script — recommended)

```bash
# (from the root of this repo)
export PROJECT_ID=<your-gcp-project-id>   # your billing-enabled GCP project; there is no default
export SUPABASE_ANON_KEY=<anon key from https://supabase.com/dashboard/project/chgqryntjoxpikmyeqgw/settings/api>
./scripts/deploy-cloud-run.sh "$PROJECT_ID"
# REGION defaults to us-east1, SERVICE to employer-based-sponsors-mcp; override via env or args 2/3.
```

The script: requires `PROJECT_ID`, enables the needed APIs, creates/updates the `SUPABASE_ANON_KEY` Secret Manager secret (value never printed/committed) and grants the Cloud Run runtime service account accessor, deploys via `gcloud run deploy --source . --allow-unauthenticated` on port 8080, creates the `mcp.h1bcompany.com` domain mapping (if absent), prints the DNS records to add, curls the service `/health`, and prints `https://mcp.h1bcompany.com/mcp`. Re-running it is safe.

**GCP project info needed from Roy:** (1) GCP project ID with billing enabled, (2) confirmation `us-east1` + service name `employer-based-sponsors-mcp` are OK, (3) Supabase **anon** key available locally (never paste it into git/chat-tracked files), (4) control of the `h1bcompany.com` DNS zone + domain ownership verified for Cloud Run domain mapping.

## Prerequisites

- Google Cloud project with billing
- `gcloud` CLI authenticated (`gcloud auth login` + `gcloud config set project PROJECT_ID`)
- APIs: Cloud Run, Cloud Build, Artifact Registry (enabled automatically by many `gcloud run deploy --source` flows)
- Supabase **anon** key only (`SUPABASE_URL` + `SUPABASE_ANON_KEY`). Never the service-role key.

## Region

Prefer **`us-east1`** so the service is near the Supabase project (`chgqryntjoxpikmyeqgw`, US East).

## Env vars (runtime — not in git)

| Variable | Required | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | yes | e.g. `https://chgqryntjoxpikmyeqgw.supabase.co` |
| `SUPABASE_ANON_KEY` | yes | Dashboard → Project Settings → API → anon public |
| `PORT` | no | Cloud Run sets this (image defaults to `8080`) |
| `HOST` | no | Defaults to `0.0.0.0` |

Pass secrets via Cloud Run env / Secret Manager — do not commit `.env` or bake keys into the image.

## Build & deploy (from this package directory)

```bash
# (from the root of this repo)

# Optional: set once
export GCP_PROJECT=YOUR_GCP_PROJECT_ID
export REGION=us-east1
export SERVICE=employer-based-sponsors-mcp

gcloud config set project "$GCP_PROJECT"

# Build container from Dockerfile and deploy
gcloud run deploy "$SERVICE" \
  --source . \
  --region "$REGION" \
  --platform managed \
  --port 8080 \
  --allow-unauthenticated \
  --set-env-vars "SUPABASE_URL=https://chgqryntjoxpikmyeqgw.supabase.co" \
  --set-secrets "SUPABASE_ANON_KEY=SUPABASE_ANON_KEY:latest"
```

If you prefer plain env (not Secret Manager) for a quick smoke deploy:

```bash
gcloud run deploy "$SERVICE" \
  --source . \
  --region "$REGION" \
  --platform managed \
  --port 8080 \
  --allow-unauthenticated \
  --set-env-vars "SUPABASE_URL=https://chgqryntjoxpikmyeqgw.supabase.co,SUPABASE_ANON_KEY=YOUR_ANON_KEY"
```

`--allow-unauthenticated` matches a public read-only MCP (same data surface as the site anon key). Tighten later with Cloud Run IAM invokers and/or MCP auth if you need a private endpoint.

### Explicit image build (Artifact Registry)

```bash
export AR_REPO=mcp
export IMAGE="${REGION}-docker.pkg.dev/${GCP_PROJECT}/${AR_REPO}/${SERVICE}:latest"

gcloud artifacts repositories create "$AR_REPO" \
  --repository-format=docker \
  --location="$REGION" \
  || true

gcloud builds submit --tag "$IMAGE" .

gcloud run deploy "$SERVICE" \
  --image "$IMAGE" \
  --region "$REGION" \
  --platform managed \
  --port 8080 \
  --allow-unauthenticated \
  --set-env-vars "SUPABASE_URL=https://chgqryntjoxpikmyeqgw.supabase.co,SUPABASE_ANON_KEY=YOUR_ANON_KEY"
```

## After deploy

```bash
# Service URL (omit trailing slash)
export SERVICE_URL="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')"

# Health (Cloud Run / LB probes can use this path)
curl -sS "$SERVICE_URL/health"

# MCP Streamable HTTP endpoint
echo "MCP URL: $SERVICE_URL/mcp"
```

Wire a host with Agent Plugins / Cursor remote config (see `mcp.remote.example.json`, now pointing at the target domain):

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

Until DNS + TLS are live, use the fallback `$SERVICE_URL/mcp`. Do not put secrets in `headers`.

## Custom domain: `mcp.h1bcompany.com`

```bash
gcloud beta run domain-mappings create \
  --service "$SERVICE" --domain mcp.h1bcompany.com --region "$REGION"
gcloud beta run domain-mappings describe \
  --domain mcp.h1bcompany.com --region "$REGION"
```

**DNS steps (at the `h1bcompany.com` registrar):**

1. Run the describe command above (the deploy script prints this automatically) and copy the `resourceRecords` it returns.
2. Typically that is a single record — add it exactly as printed, usually: **CNAME `mcp` → `ghs.googlehosted.com.`** (if the describe output gives different type/rrdata, use that instead).
3. Wait for DNS to propagate, then Cloud Run provisions the managed TLS certificate automatically (this can take a while; the `*.run.app` URL keeps working meanwhile).
4. Verify: `curl -sS https://mcp.h1bcompany.com/health` → `{ "ok": true, ... }`, then use `https://mcp.h1bcompany.com/mcp` as the MCP URL.

Prerequisite: domain ownership must be verified (Google Search Console) for the account/project creating the mapping. Domain mappings are region-scoped — this assumes `us-east1`.

## Local HTTP smoke (no GCP)

```bash
# (from the root of this repo)
cp .env.example .env   # set anon key
npm install && npm run build
npm run start:http
# → http://127.0.0.1:8080/health and /mcp
```

## Design notes

- **Stateless** `StreamableHTTPServerTransport` (`sessionIdGenerator: undefined`) — safe for Cloud Run scale-out / scale-to-zero.
- Container **CMD** is `node dist/http.js`. Stdio entry `dist/index.js` is unchanged for local plugin installs.
- Health: `GET /health` → `{ ok: true, ... }`.
