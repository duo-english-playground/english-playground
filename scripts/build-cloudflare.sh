#!/usr/bin/env bash
# Cloudflare Pages build: static-export the Next app to out/.
# app/api route handlers are incompatible with `output: 'export'`, so they
# are moved aside for the build (restored afterwards, even on failure).
# On Cloudflare the same endpoints are served by functions/api/*.ts.
set -euo pipefail
cd "$(dirname "$0")/.."

restore() {
  if [ -d .cf-api-backup ]; then
    rm -rf app/api
    mv .cf-api-backup app/api
  fi
}
trap restore EXIT

rm -rf .cf-api-backup
mv app/api .cf-api-backup
STATIC_EXPORT=1 npx next build
test -f out/index.html
echo "Static export OK: out/index.html"
