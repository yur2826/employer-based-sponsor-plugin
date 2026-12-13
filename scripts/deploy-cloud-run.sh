#!/usr/bin/env bash
# Idempotent Cloud Run deploy for the employer-based-sponsors MCP server.
#
# Usage:
#   export PROJECT_ID=<your-gcp-project-id>          # required, never guessed
#   export SUPABASE_ANON_KEY=<anon key>              # only needed on first run
#   ./scripts/deploy-cloud-run.sh                    # or: ./scripts/deploy-cloud-run.sh PROJECT_ID [REGION] [SERVICE]
#
# Env overrides: PROJECT_ID|GCP_PROJECT, REGION (us-east1), SERVICE
# (employer-based-sponsors-mcp), CUSTOM_DOMAIN (mcp.h1bcompany.com),
# SUPABASE_URL, SECRET_NAME (SUPABASE_ANON_KEY).
# SUPABASE_ANON_KEY is stored in Secret Manager and mounted via
# --set-secrets; it is never committed, echoed, or baked into the image.
set -euo pipefail

PROJECT_ID="${1:-${PROJECT_ID:-${GCP_PROJECT:-}}}"
REGION="${2:-${REGION:-us-east1}}"
SERVICE="${3:-${SERVICE:-employer-based-sponsors-mcp}}"
CUSTOM_DOMAIN="${CUSTOM_DOMAIN:-mcp.h1bcompany.com}"
SUPABASE_URL="${SUPABASE_URL:-https://chgqryntjoxpikmyeqgw.supabase.co}"
SECRET_NAME="${SECRET_NAME:-SUPABASE_ANON_KEY}"

if [[ -z "$PROJECT_ID" ]]; then
  echo "ERROR: PROJECT_ID is required (no default is invented)." >&2
  echo "Run: PROJECT_ID=<your-gcp-project-id> SUPABASE_ANON_KEY=<anon-key> $0" >&2
  exit 2
fi
command -v gcloud >/dev/null || { echo "ERROR: gcloud not found. Install Google Cloud CLI, then: gcloud auth login" >&2; exit 2; }
gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null | grep -q . || {
  echo "ERROR: no active gcloud account. Run: gcloud auth login" >&2; exit 2; }

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/.."  # plugin dir = Dockerfile / --source context

echo "==> Project: $PROJECT_ID  Region: $REGION  Service: $SERVICE"
gcloud config set project "$PROJECT_ID" >/dev/null
gcloud services enable run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com secretmanager.googleapis.com

# --- Secret Manager (idempotent) ---
if ! gcloud secrets describe "$SECRET_NAME" >/dev/null 2>&1; then
  if [[ -z "${SUPABASE_ANON_KEY:-}" ]]; then
    echo "ERROR: secret $SECRET_NAME does not exist and SUPABASE_ANON_KEY is unset." >&2
    echo "Either: export SUPABASE_ANON_KEY=<anon key from https://supabase.com/dashboard/project/chgqryntjoxpikmyeqgw/settings/api> and re-run," >&2
    echo "or create it first: printf %s \"\$SUPABASE_ANON_KEY\" | gcloud secrets create $SECRET_NAME --data-file=- --replication-policy=automatic" >&2
    exit 2
  fi
  gcloud secrets create "$SECRET_NAME" --replication-policy=automatic >/dev/null
fi
if [[ -n "${SUPABASE_ANON_KEY:-}" ]]; then
  printf %s "$SUPABASE_ANON_KEY" | gcloud secrets versions add "$SECRET_NAME" --data-file=- >/dev/null
  echo "==> Stored new version of secret $SECRET_NAME (value not printed)"
fi
# Default Cloud Run runtime SA needs read access to the secret.
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
gcloud secrets add-iam-policy-binding "$SECRET_NAME" \
  --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" \
  --role="roles/secretmanager.secretAccessor" >/dev/null

# --- Deploy (idempotent: creates or updates the service) ---
gcloud run deploy "$SERVICE" \
  --source . \
  --region "$REGION" \
  --platform managed \
  --port 8080 \
  --allow-unauthenticated \
  --set-env-vars "SUPABASE_URL=${SUPABASE_URL}" \
  --set-secrets "SUPABASE_ANON_KEY=${SECRET_NAME}:latest"

SERVICE_URL="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')"
echo "==> Service URL: $SERVICE_URL"
for i in $(seq 1 12); do curl -fsS "$SERVICE_URL/health" && echo && break || { [[ $i -eq 12 ]] && exit 1; sleep 5; }; done

# --- Custom domain mapping (idempotent) ---
if gcloud beta run domain-mappings describe --domain "$CUSTOM_DOMAIN" --region "$REGION" >/dev/null 2>&1; then
  echo "==> Domain mapping for $CUSTOM_DOMAIN already exists"
else
  gcloud beta run domain-mappings create --service "$SERVICE" --domain "$CUSTOM_DOMAIN" --region "$REGION" || \
    echo "WARN: domain mapping failed (unsupported region / unverified domain?). Verify $CUSTOM_DOMAIN ownership in Google Search Console, then re-run."
fi
echo "==> DNS records to add at your h1bcompany.com registrar (from the mapping):"
gcloud beta run domain-mappings describe --domain "$CUSTOM_DOMAIN" --region "$REGION" \
  --format='table(status.resourceRecords[].type,status.resourceRecords[].name,status.resourceRecords[].rrdata)' 2>/dev/null || true
echo "    Typically: CNAME  mcp  ->  ghs.googlehosted.com.  (use the rrdata printed above if it differs)"
echo "    TLS cert provisioning starts only after DNS resolves; allow time before https://$CUSTOM_DOMAIN/health succeeds."

curl -fsS "https://$CUSTOM_DOMAIN/health" && echo || \
  echo "NOTE: https://$CUSTOM_DOMAIN/health not live yet (expected until DNS + cert provision). Service URL health above is authoritative."
echo "MCP URL: https://$CUSTOM_DOMAIN/mcp"
echo "Fallback MCP URL: $SERVICE_URL/mcp"
