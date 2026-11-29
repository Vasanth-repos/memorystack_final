begin;

do $$ begin
  if exists(
    select 1 from pg_policies
    where schemaname='public' and tablename='practice_problem_judge_data'
      and ('authenticated'=any(roles) or 'public'=any(roles))
  ) then
    raise exception 'hidden judge data has a client policy';
  end if;

  if exists(
    select 1 from pg_policies
    where schemaname='public' and tablename='code_submissions' and cmd in ('INSERT','ALL')
  ) then
    raise exception 'clients can insert submissions';
  end if;

  if exists(
    select 1 from pg_policies
    where schemaname='public' and tablename='problem_catalog' and cmd in ('INSERT','UPDATE','DELETE','ALL')
  ) then
    raise exception 'clients can write catalog';
  end if;

  if not exists(
    select 1 from pg_policies
    where schemaname='public' and tablename='user_profiles' and cmd='SELECT'
  ) then
    raise exception 'user_profiles RLS select policy missing';
  end if;

  if not exists(
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='complete_verified_revision' and p.prosecdef
  ) then
    raise exception 'secure completion RPC missing';
  end if;

  if not exists(
    select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname='check_and_increment_rate_limit' and p.prosecdef
  ) then
    raise exception 'atomic rate limit RPC missing';
  end if;

  if exists(
    select 1 from information_schema.columns
    where table_schema='public' and table_name='solution_snapshots' and column_name='source_code' and is_nullable='NO'
  ) then
    raise exception 'solution_snapshots.source_code should be nullable for optional-code problems';
  end if;
end $$;

rollback;
