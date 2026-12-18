#!/usr/bin/env bash
set -euo pipefail

# This runner intentionally has no remote database URL input, secrets, project
# linking, or staging access. The container and marker must both be disposable.
[[ "${UCL_DISPOSABLE_DB_TEST:-}" == "fresh-local-ci" ]] || {
  echo "Refusing database tests without explicit local disposable opt-in." >&2
  exit 1
}
cd "$(dirname "$0")/.."
db='postgresql://postgres:postgres@127.0.0.1:54322/postgres'
psql_ci() { psql -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose "$db" "$@"; }
[[ "$(psql_ci -Atc 'select purpose from ucl_disposable_ci.marker')" == 'fresh-local-integration-database' ]]
[[ "$(psql_ci -Atc 'select count(*) from auth.users')" == '0' ]]
[[ "$(psql_ci -Atc 'select count(*) from public.events')" == '0' ]]

for test_sql in supabase/tests/*.sql; do
  echo "::group::$(basename "$test_sql")"
  psql_ci -f "$test_sql"
  echo "::endgroup::"
done
# Every transaction test must leave the database empty before the committed race.
[[ "$(psql_ci -Atc 'select count(*) from auth.users')" == '0' ]]
[[ "$(psql_ci -Atc 'select count(*) from public.events')" == '0' ]]
psql_ci -f supabase/tests/disposable/registration_race_setup.sql
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
event='f0c46000-0000-4001-8000-000000000002'
player_id() { printf 'f0c46000-0000-4000-8000-%012d' "$1"; }
tournament_id() { printf 'f0c46000-0000-4001-8000-%012d' "$1"; }
register() {
  local actor="$1" tid="$2" player="$3" partner="${4:-}" statement
  if [[ -n "$partner" ]]; then
    statement="select public.competition_team_registration_write('$event','$tid','register','$player','$partner',null);"
  else
    statement="select public.competition_registration_write('$event','$tid','register','$player');"
  fi
  # Hold the row lock briefly, forcing the second independent connection to
  # re-check the last slot after the first commit instead of using a stale count.
  psql_ci <<SQL
begin;
set local role authenticated;
set local request.jwt.claim.sub='$actor';
$statement
select pg_sleep(0.4);
commit;
SQL
}
race() {
  local label="$1" idx="$2" count="$3" candidate_a="$4" candidate_b="$5" partner_a="${6:-}" partner_b="${7:-}"
  local tid a b rc_a=0 rc_b=0 actual table_name expected_error
  tid="$(tournament_id "$idx")"
  a="$(player_id "$candidate_a")"; b="$(player_id "$candidate_b")"
  [[ -z "$partner_a" ]] || partner_a="$(player_id "$partner_a")"
  [[ -z "$partner_b" ]] || partner_b="$(player_id "$partner_b")"
  register "$(player_id 1)" "$tid" "$a" "$partner_a" >"$scratch/a.log" 2>&1 &
  local pid_a=$!
  register "$(player_id 2)" "$tid" "$b" "$partner_b" >"$scratch/b.log" 2>&1 &
  local pid_b=$!
  wait "$pid_a" || rc_a=$?
  wait "$pid_b" || rc_b=$?
  case "$idx" in
    4) expected_error='Team capacity reached' ;;
    5) expected_error='Tournament player capacity reached' ;;
    *) expected_error='Tournament capacity reached' ;;
  esac
  if [[ "$rc_a" == 0 && "$rc_b" == 3 ]]; then
    grep -E "22023:.*$expected_error" "$scratch/b.log" || { cat "$scratch/a.log" "$scratch/b.log" >&2; exit 1; }
  elif [[ "$rc_b" == 0 && "$rc_a" == 3 ]]; then
    grep -E "22023:.*$expected_error" "$scratch/a.log" || { cat "$scratch/a.log" "$scratch/b.log" >&2; exit 1; }
  else
    cat "$scratch/a.log" "$scratch/b.log" >&2
    echo "Race failed: expected one commit and one capacity rejection" >&2
    exit 1
  fi
  table_name='public.tournament_entries'
  [[ "$idx" != 5 ]] || table_name='app_private.tournament_player_registrations'
  actual="$(psql_ci -Atc "select count(*) from $table_name where tournament_id='$tid' and status<>'withdrawn'")"
  [[ "$actual" == "$count" ]] || { echo "Race roster exceeded or missed capacity" >&2; exit 1; }
  echo "PASS: $label — exactly one committed last slot; final count $actual"
}
race 'Implicit singles cap' 3 128 130 131
race 'Implicit fixed-doubles cap' 4 128 257 259 258 260
race 'Implicit blind-draw player cap' 5 256 258 259
race 'Explicit smaller singles cap' 6 2 4 5
echo 'PASS: all four independent-connection registration races'
