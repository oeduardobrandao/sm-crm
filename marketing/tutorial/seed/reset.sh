#!/bin/bash
# Rebuilds the LOCAL Supabase database for a clean capture run:
# migrations + seed.sql, then the local-only fixes and the prod plan catalog.
# Needs the worktree's supabase/config.toml port overrides (api 54621, db 54622).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
DB="${TUTORIAL_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54622/postgres}"
case "$DB" in *127.0.0.1*|*localhost*) ;; *) echo "refusing: $DB is not local" >&2; exit 1;; esac
grep -q "port = 54621" "$REPO/supabase/config.toml" || { echo "config.toml lacks the local port overrides" >&2; exit 1; }

cd "$REPO"
npx supabase db reset --local
psql "$DB" -v ON_ERROR_STOP=1 -q -f "$HERE/local-fixes.sql"
psql "$DB" -v ON_ERROR_STOP=1 -q -f "$HERE/plans-prod.sql"
echo "local db reset + fixes + prod plan catalog"
