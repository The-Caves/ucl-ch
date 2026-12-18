#!/usr/bin/env bash
set -euo pipefail

# This runner intentionally has no remote database URL input, secrets, project
# linking, or staging access. The container and marker must both be disposable.
[[ "${UCL_DISPOSABLE_DB_TEST:-}" == "fresh-local-ci" ]] || {
  echo "Refusing database tests without explicit local disposable opt-in." >&2
  exit 1
}
cd "$(dirname "$0")/.."
# The pinned local stack uses its documented disposable default password.
# Never accept a hosted connection URL or credentials from the environment.
db='postgresql://postgres@127.0.0.1:54322/postgres'
export PGPASSWORD=postgres PGCONNECT_TIMEOUT=5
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
registration_statement() {
  local tid="$1" player="$2" partner="${3:-}"
  if [[ -n "$partner" ]]; then
    printf "select public.competition_team_registration_write('%s','%s','register','%s','%s',null);\n" "$event" "$tid" "$player" "$partner"
  else
    printf "select public.competition_registration_write('%s','%s','register','%s');\n" "$event" "$tid" "$player"
  fi
}
# Poll only for a verifiable database state, not for an assumed timing window.
# A worker timeout bounds every connection; the coordinator fails closed if
# either handshake is not observed within 20 seconds.
wait_for_database() {
  local description="$1" query="$2" deadline=$((SECONDS+20))
  while (( SECONDS < deadline )); do
    if [[ "$(psql_ci -Atc "$query")" == t ]]; then return 0; fi
    sleep 0.1
  done
  echo "Race synchronization failed: $description" >&2
  cat "$scratch/a.log" "$scratch/b.log" >&2
  return 1
}
race() {
  local label="$1" idx="$2" count="$3" candidate_a="$4" candidate_b="$5" partner_a="${6:-}" partner_b="${7:-}"
  local tid a b rc_a=0 rc_b=0 actual table_name expected_error app_a app_b gate pid_a pid_b actor_a actor_b statement_a statement_b
  tid="$(tournament_id "$idx")"
  a="$(player_id "$candidate_a")"; b="$(player_id "$candidate_b")"
  [[ -z "$partner_a" ]] || partner_a="$(player_id "$partner_a")"
  [[ -z "$partner_b" ]] || partner_b="$(player_id "$partner_b")"
  actor_a="$(player_id 1)"; actor_b="$(player_id 2)"
  statement_a="$(registration_statement "$tid" "$a" "$partner_a")"
  statement_b="$(registration_statement "$tid" "$b" "$partner_b")"
  # New player commands share the same parent-first lock with director writes.
  if [[ "$idx" == 7 || "$idx" == 8 ]]; then
    actor_b="$b"
    statement_b="select public.player_register('$event','$tid');"
  fi
  if [[ "$idx" == 8 ]]; then
    actor_a="$a"
    statement_a="select public.player_register('$event','$tid');"
  fi
  app_a="ucl_capacity_a_$idx"; app_b="ucl_capacity_b_$idx"
  : >"$scratch/a.log"; : >"$scratch/b.log"
  # Keep connection A open on its private FIFO. It commits only when the
  # coordinator has observed B blocked by A in pg_stat_activity.
  mkfifo "$scratch/gate-$idx"
  exec {gate}<>"$scratch/gate-$idx"
  PGAPPNAME="$app_a" timeout 60s psql -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose "$db" \
    <"$scratch/gate-$idx" >"$scratch/a.log" 2>&1 &
  pid_a=$!
  printf '%s\n' "begin;" "set local role authenticated;" "set local request.jwt.claim.sub='$actor_a';" \
    "$statement_a" "select 'ucl_race_a_ready';" >&"$gate"
  if ! wait_for_database 'A completed the registration and is holding an open transaction' \
    "select exists(select 1 from pg_stat_activity where application_name='$app_a' and state='idle in transaction' and xact_start is not null and query like '%ucl_race_a_ready%')"; then
    printf '%s\n' 'rollback;' '\q' >&"$gate" || true
    exec {gate}>&-
    kill "$pid_a" 2>/dev/null || true
    wait "$pid_a" || true
    exit 1
  fi

  PGAPPNAME="$app_b" timeout 60s psql -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose "$db" >"$scratch/b.log" 2>&1 <<SQL &
begin;
set local role authenticated;
set local request.jwt.claim.sub='$actor_b';
$statement_b
commit;
SQL
  pid_b=$!
  if ! wait_for_database 'B is actively waiting on a lock held by A' \
    "select exists(select 1 from pg_stat_activity a cross join pg_stat_activity b where a.application_name='$app_a' and b.application_name='$app_b' and a.pid<>b.pid and a.state='idle in transaction' and a.xact_start is not null and b.xact_start is not null and b.state='active' and b.wait_event_type='Lock' and (b.query like '%competition%registration_write%' or b.query like '%player_register%') and a.pid=any(pg_blocking_pids(b.pid)))"; then
    printf '%s\n' 'rollback;' '\q' >&"$gate" || true
    exec {gate}>&-
    kill "$pid_a" "$pid_b" 2>/dev/null || true
    wait "$pid_a" || true
    wait "$pid_b" || true
    exit 1
  fi
  echo "PASS: $label — independent connection B verified blocked by open transaction A"
  printf '%s\n' 'commit;' '\q' >&"$gate"
  exec {gate}>&-
  wait "$pid_a" || rc_a=$?
  wait "$pid_b" || rc_b=$?
  case "$idx" in
    4) expected_error='Team capacity reached' ;;
    5) expected_error='Tournament player capacity reached' ;;
    *) expected_error='Tournament capacity reached' ;;
  esac
  if [[ "$rc_a" != 0 || "$rc_b" != 3 ]] ||
    ! grep -qx 'COMMIT' "$scratch/a.log" ||
    ! grep -E "22023:.*$expected_error" "$scratch/b.log" ||
    grep -qx 'COMMIT' "$scratch/b.log"; then
    cat "$scratch/a.log" "$scratch/b.log" >&2
    echo "Race failed: expected the synchronized holder to commit and the blocked writer to receive the capacity rejection" >&2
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
race 'Director and player share final slot' 7 2 4 5
race 'Two players share final slot' 8 2 4 5
echo 'PASS: all six independent-connection registration races'
