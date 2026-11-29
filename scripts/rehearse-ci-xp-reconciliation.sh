#!/usr/bin/env bash
# OC-D-002 G0: backup-restore reconciliation rehearsal on the disposable PostgreSQL service owned by this CI job.
# Dumps the populated generation-6 fixture, restores it into a FRESH database, plans, applies the approved manifest,
# proves the rerun is idempotent and the stale manifest is refused, then restores the same dump again and proves the
# restore reproduces the exact pre-apply state (the rollback path). Only counts, hashes and digests are printed.
set -euo pipefail
: "${CI_POSTGRES_CONTAINER:?Expected the PostgreSQL service container ID}"
: "${CI_DATABASE_URL:?Expected the CI service URL}"
# CI_POSTGRES_CONTAINER=local runs the same steps against a local disposable cluster (PGHOST/PGPORT/PGUSER from the environment).
if [ "$CI_POSTGRES_CONTAINER" = local ]; then
  pg() { "$@"; }; put_list() { cat > /tmp/g0-restore.list; }
else
  pg() { docker exec --user postgres -e PGUSER=gwap_ci "$CI_POSTGRES_CONTAINER" "$@"; }
  put_list() { docker exec -i --user postgres "$CI_POSTGRES_CONTAINER" sh -c 'cat > /tmp/g0-restore.list'; }
fi
source_db="${CI_SOURCE_DB:-gwapoholics_phased_ci}"
restore_db="gwapoholics_g0_restore_ci"
rollback_db="gwapoholics_g0_rollback_restore_ci"
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT; chmod 700 "$work"
url_for() { node -e 'const u=new URL(process.argv[1]);u.pathname="/"+process.argv[2];console.log(u.toString())' "$CI_DATABASE_URL" "$1"; }
restore_into() {
  pg createdb "$1"
  pg pg_restore --list /tmp/g0-source.dump | sed -E '/ SCHEMA - public /d' | put_list
  pg pg_restore --use-list=/tmp/g0-restore.list --single-transaction --exit-on-error --no-owner --no-acl -d "$1" /tmp/g0-source.dump
}
run() { GWAP_XP_RECONCILIATION_REHEARSAL=isolated-disposable-restore-only GWAP_REHEARSAL_DATABASE_URL="$(url_for "$1")" node scripts/xp-reconciliation-rehearsal.mjs "${@:2}"; }
field() { node -e 'const o=JSON.parse(require("fs").readFileSync(0,"utf8"));console.log(process.argv[1].split(".").reduce((v,k)=>v[k],o))' "$1"; }

pg pg_dump --schema=public --format=custom --no-owner --no-acl -d "$source_db" -f /tmp/g0-source.dump
restore_into "$restore_db"
run "$restore_db" plan --manifest "$work/manifest.json" | tee "$work/plan.json"
digest=$(field digest < "$work/plan.json")
test "$(field batchStatus < "$work/plan.json")" = DRY_RUN_ONLY
test "$(field candidateAwards < "$work/plan.json")" -gt 0
test "$(field capitalDeltaG < "$work/plan.json")" = 0
run "$restore_db" apply --manifest "$work/manifest.json" --approve "$digest" --receipt "$work/receipt.json" | tee "$work/apply.json"
test "$(field nonJournalStateUnchanged < "$work/apply.json")" = true
run "$restore_db" verify | tee "$work/after.json"
test "$(field candidateAwards < "$work/after.json")" = 0
test "$(field batchStatus < "$work/after.json")" = DRY_RUN_ONLY
# The approved manifest cannot be applied twice: the database no longer matches it.
set +e; run "$restore_db" apply --manifest "$work/manifest.json" --approve "$digest" 2>"$work/stale.err"; code=$?; set -e
test "$code" = 3 && grep -q stale_manifest "$work/stale.err"
# Rollback by restore: the same dump restored again reproduces the exact pre-apply state, journal included.
restore_into "$rollback_db"
run "$rollback_db" verify > "$work/rollback.json"
node -e '
const [plan, after, rollback] = process.argv.slice(1).map((f) => JSON.parse(require("fs").readFileSync(f, "utf8")));
for (const g of ["capital","origin","business","legacy","receipts"]) {
  if (after.stateHashes[g] !== plan.stateHashes[g]) throw new Error("apply changed " + g);
  if (rollback.stateHashes[g] !== plan.stateHashes[g]) throw new Error("restore differs in " + g);
}
if (rollback.stateHashes.journal !== plan.stateHashes.journal || after.stateHashes.journal === plan.stateHashes.journal) throw new Error("journal hash check failed");
// The digest also binds the database name, so the restored copy is compared on its content: the same pending awards and
// every hash group, the journal included.
if (rollback.candidateAwards !== plan.candidateAwards || rollback.proposedXp !== plan.proposedXp || JSON.stringify(rollback.perFounder) !== JSON.stringify(plan.perFounder)) throw new Error("restored copy does not reproduce the pre-apply plan");
console.log("G0 restore rehearsal: applied " + plan.candidateAwards + " awards (" + plan.proposedXp + " XP) to " + plan.founders + " founders; capital, Origin, business, legacy and receipts unchanged; rerun refused as stale; restore reproduced the exact pre-apply state.");
' "$work/plan.json" "$work/after.json" "$work/rollback.json"
