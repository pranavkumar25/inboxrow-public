#!/usr/bin/env bash
#
# Push the environment variables this app needs from .env.local into the linked
# Vercel project (production + preview). Secrets are read from .env.local — none
# are hardcoded here.
#
# Run AFTER:  npx vercel login  &&  npx vercel link
# Usage:      scripts/vercel-env-push.sh https://<your-project>.vercel.app
#
# The URL you pass becomes AUTH_URL + TRACKING_BASE_URL (the public domain Gmail
# and the Apps Script call back to). Re-runnable: it removes then re-adds each var.
set -euo pipefail

DOMAIN="${1:-}"
if [ -z "$DOMAIN" ]; then
  echo "Usage: $0 https://<your-project>.vercel.app" >&2
  exit 1
fi

ENV_FILE=".env.local"
[ -f "$ENV_FILE" ] || { echo "Run from the repo root — $ENV_FILE not found." >&2; exit 1; }

# Read KEY from .env.local, stripping surrounding double quotes.
getval() {
  local line
  line="$(grep -E "^$1=" "$ENV_FILE" | head -1)"
  line="${line#*=}"; line="${line%\"}"; line="${line#\"}"
  printf '%s' "$line"
}

push() { # name value
  local name="$1" value="$2" target
  for target in production preview; do
    npx vercel env rm "$name" "$target" -y >/dev/null 2>&1 || true
    printf '%s' "$value" | npx vercel env add "$name" "$target" >/dev/null
    echo "  set $name ($target)"
  done
}

# Copied verbatim from .env.local.
for v in AUTH_SECRET TOKEN_ENCRYPTION_KEY INGEST_SECRET DATABASE_URL DIRECT_URL \
         AUTH_GOOGLE_ID AUTH_GOOGLE_SECRET ADMIN_EMAILS \
         NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY; do
  push "$v" "$(getval "$v")"
done

# Public-domain vars — the whole point of deploying.
push AUTH_URL "$DOMAIN"
push TRACKING_BASE_URL "$DOMAIN"

echo "Done. Next:  npx vercel --prod"
