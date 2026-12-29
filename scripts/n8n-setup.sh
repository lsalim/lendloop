#!/usr/bin/env bash
# Loads LendLoop's credentials and workflows into the local n8n and publishes
# them. Safe to run again: it overwrites what it created before.
#
# Needs: `docker compose up -d` (n8n) and `npx convex dev` (Convex) running.
# The HMAC secrets are read from the Convex env and sent to n8n over stdin,
# so they never land in this repo, in a file on your machine, or in a command line.
set -euo pipefail
cd "$(dirname "$0")/.."

# The error workflow first, so it is live before the workflows that report to it.
WORKFLOW_IDS=(LendLoopErrors01 LendLoopLoanEvts LendLoopOverdue1)

convex_env() {
  local value
  value=$(npx convex env get "$1" 2>/dev/null | tail -n 1)
  if [[ ! "$value" =~ ^[0-9a-f]{64}$ ]]; then
    echo "Convex env $1 is missing or not 64 hex characters. See .env.example." >&2
    exit 1
  fi
  printf '%s' "$value"
}

# Runs an n8n CLI command on a JSON file piped in on stdin; the file exists
# inside the container only while the command runs.
n8n_import() {
  docker compose exec -T n8n sh -c '
    umask 077; f=$(mktemp); cat > "$f"
    n8n "$0" --input="$f"; status=$?
    rm -f "$f"; exit $status' "$1"
}

# Where n8n, inside Docker, reaches Convex's HTTP routes: the site URL that
# `npx convex dev` wrote to .env.local, with 127.0.0.1 or localhost swapped for
# host.docker.internal. Set CONVEX_SITE_URL_FOR_N8N to use another address.
convex_site_url_for_n8n() {
  local url=${CONVEX_SITE_URL_FOR_N8N:-}
  if [[ -z "$url" ]]; then
    url=$(grep -E '^NEXT_PUBLIC_CONVEX_SITE_URL=' .env.local 2>/dev/null | tail -n 1 | cut -d= -f2- | tr -d '"' || true)
    url=${url/127.0.0.1/host.docker.internal}
    url=${url/localhost/host.docker.internal}
  fi
  if [[ ! "$url" =~ ^https?://[^#[:space:]]+$ ]]; then
    echo "No NEXT_PUBLIC_CONVEX_SITE_URL in .env.local. Run npx convex dev first." >&2
    exit 1
  fi
  printf '%s' "${url%/}"
}

# Read first: a failure here stops the script (set -e) before anything is imported.
convex_to_n8n=$(convex_env CONVEX_TO_N8N_SECRET)
n8n_to_convex=$(convex_env N8N_TO_CONVEX_SECRET)
site_url=$(convex_site_url_for_n8n)

echo "Importing credentials..."
n8n_import import:credentials <<JSON
[{
  "id": "lendloopC2Nhmac1",
  "name": "LendLoop: Convex to n8n secret",
  "type": "crypto",
  "data": { "hmacSecret": "$convex_to_n8n" }
}, {
  "id": "lendloopN2Chmac1",
  "name": "LendLoop: n8n to Convex secret",
  "type": "crypto",
  "data": { "hmacSecret": "$n8n_to_convex" }
}]
JSON

# The workflow files use http://host.docker.internal:3211, the default local
# address; each import swaps in this deployment's address.
for file in n8n/workflows/*.json; do
  echo "Importing $file (Convex at $site_url)..."
  sed "s#http://host.docker.internal:3211#$site_url#g" "$file" | n8n_import import:workflow
done

for id in "${WORKFLOW_IDS[@]}"; do
  docker compose exec -T n8n n8n publish:workflow --id="$id"
done

echo "Restarting n8n so the published webhooks are live..."
docker compose restart n8n >/dev/null
for _ in $(seq 1 30); do
  curl -sf http://localhost:5678/healthz >/dev/null && break
  sleep 2
done
echo "Done. Workflows: http://localhost:5678"
