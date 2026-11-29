begin;

-- 1. Dedicated per-user profile table synced automatically with auth.users (Google & Email)
create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  auth_provider text not null default 'email',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_user_profiles_email on public.user_profiles(email);
alter table public.user_profiles enable row level security;

drop policy if exists "own_user_profiles_select" on public.user_profiles;
create policy "own_user_profiles_select"
  on public.user_profiles for select to authenticated
  using (auth.uid() = id);

drop policy if exists "own_user_profiles_insert" on public.user_profiles;
create policy "own_user_profiles_insert"
  on public.user_profiles for insert to authenticated
  with check (auth.uid() = id);

drop policy if exists "own_user_profiles_update" on public.user_profiles;
create policy "own_user_profiles_update"
  on public.user_profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

create or replace function public.sync_auth_user_to_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_avatar text;
  v_provider text;
begin
  v_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    split_part(coalesce(new.email, ''), '@', 1),
    'Learner'
  );
  v_avatar := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'avatar_url'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'picture'), '')
  );
  v_provider := coalesce(
    nullif(trim(new.raw_app_meta_data ->> 'provider'), ''),
    'email'
  );

  insert into public.user_profiles (id, email, full_name, avatar_url, auth_provider, updated_at)
  values (new.id, new.email, v_name, v_avatar, v_provider, now())
  on conflict (id) do update set
    email = coalesce(excluded.email, public.user_profiles.email),
    full_name = coalesce(nullif(excluded.full_name, ''), public.user_profiles.full_name),
    avatar_url = coalesce(excluded.avatar_url, public.user_profiles.avatar_url),
    auth_provider = coalesce(excluded.auth_provider, public.user_profiles.auth_provider),
    updated_at = now();

  return new;
end;
$$;

drop trigger if exists trg_sync_auth_user_to_profile on auth.users;
create trigger trg_sync_auth_user_to_profile
  after insert or update on auth.users
  for each row
  execute function public.sync_auth_user_to_profile();

-- Backfill existing auth.users rows safely if upgrading
insert into public.user_profiles (id, email, full_name, avatar_url, auth_provider)
select
  u.id,
  u.email,
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(trim(u.raw_user_meta_data ->> 'name'), ''), split_part(coalesce(u.email, ''), '@', 1), 'Learner'),
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'avatar_url'), ''), nullif(trim(u.raw_user_meta_data ->> 'picture'), '')),
  coalesce(nullif(trim(u.raw_app_meta_data ->> 'provider'), ''), 'email')
from auth.users u
on conflict (id) do nothing;

-- 2. Make original solution code optional in solution_snapshots + add composite scale indexes
alter table public.solution_snapshots alter column source_code drop not null;

create index if not exists idx_revisions_user_status_due
  on public.revisions(user_id, status, due_date);
create index if not exists idx_problems_user_created
  on public.problems(user_id, created_at desc);
create index if not exists idx_solution_snapshots_user_problem_success
  on public.solution_snapshots(user_id, problem_id, is_successful, created_at desc);

-- 3. Atomic, race-free rate limiting RPC for 1,000+ concurrent college users
create or replace function public.check_and_increment_rate_limit(
  p_user_id uuid,
  p_action text,
  p_limit int,
  p_window_seconds int
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_window timestamptz;
  v_count int;
begin
  v_window := to_timestamp(floor(extract(epoch from now()) / greatest(1, p_window_seconds)) * greatest(1, p_window_seconds));
  insert into public.api_rate_limits (user_id, action, window_started_at, request_count)
  values (p_user_id, p_action, v_window, 1)
  on conflict (user_id, action, window_started_at)
  do update set request_count = public.api_rate_limits.request_count + 1
  returning request_count into v_count;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.check_and_increment_rate_limit(uuid, text, int, int) from public;

-- 4. Update memory strength RPC to also populate next_revision_date consistently
create or replace function public.update_memory_strength_atomic(
  p_user_id uuid,
  p_topic text,
  p_score int
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_existing public.memory_strength%rowtype;
  v_count int;
  v_avg double precision;
  v_success double precision;
  v_strength double precision;
  v_date date := (now() at time zone 'Asia/Kolkata')::date;
  v_next_due date;
begin
  if auth.uid() is null or auth.uid() <> p_user_id then
    raise exception 'Not authorized';
  end if;

  select min(r.due_date)
    into v_next_due
  from public.revisions r
  join public.problems p on p.id = r.problem_id
  where r.user_id = p_user_id
    and p.topic = p_topic
    and r.status in ('pending', 'in_progress', 'overdue');

  select * into v_existing
  from public.memory_strength
  where user_id = p_user_id and topic = p_topic
  for update;

  if not found then
    insert into public.memory_strength (
      user_id, topic, strength_score, revision_count, success_rate, avg_score, last_revision_date, next_revision_date, updated_at
    ) values (
      p_user_id,
      p_topic,
      greatest(0, least(100, p_score)),
      1,
      case when p_score >= 60 then 100 else 0 end,
      greatest(0, least(100, p_score)),
      v_date,
      v_next_due,
      now()
    );
    return;
  end if;

  v_count := v_existing.revision_count + 1;
  v_avg := ((coalesce(v_existing.avg_score, 0) * v_existing.revision_count) + greatest(0, least(100, p_score))) / v_count;
  v_success := (((coalesce(v_existing.success_rate, 0) / 100.0 * v_existing.revision_count) + case when p_score >= 60 then 1 else 0 end) / v_count) * 100.0;
  v_strength := coalesce(v_existing.strength_score, 0) * 0.60 + greatest(0, least(100, p_score)) * 0.40;

  update public.memory_strength
  set
    strength_score = least(100, greatest(0, v_strength)),
    revision_count = v_count,
    success_rate = least(100, greatest(0, v_success)),
    avg_score = least(100, greatest(0, v_avg)),
    last_revision_date = v_date,
    next_revision_date = v_next_due,
    updated_at = now()
  where id = v_existing.id;
end;
$$;

revoke all on function public.update_memory_strength_atomic(uuid, text, int) from public;

-- 5. Update add_solved_problem_atomic:
--    - supports optional sourceCode, topic, subtopic, pattern
--    - schedules [0, 1, 3, 7, 15, 30, 60, 90, 180, 365] intervals matching client PRD
create or replace function public.add_solved_problem_atomic(
  p_name text,
  p_platform text,
  p_difficulty text,
  p_topic text default 'Algorithms',
  p_subtopic text default 'General',
  p_pattern text default 'Standard Pattern',
  p_url text default null,
  p_solved_date date default ((now() at time zone 'Asia/Kolkata')::date),
  p_catalog_problem_id uuid default null,
  p_language text default 'python',
  p_source_code text default null,
  p_explanation text default null,
  p_time_complexity text default null,
  p_space_complexity text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_problem uuid;
  v_snapshot uuid := null;
  v_intervals int[] := array[0, 1, 3, 7, 15, 30, 60, 90, 180, 365];
  v_i int;
  v_topic text := coalesce(nullif(trim(p_topic), ''), 'Algorithms');
  v_subtopic text := coalesce(nullif(trim(p_subtopic), ''), 'General');
  v_pattern text := coalesce(nullif(trim(p_pattern), ''), 'Standard Pattern');
  v_lang text := coalesce(nullif(trim(p_language), ''), 'python');
  v_code text := nullif(trim(coalesce(p_source_code, '')), '');
begin
  if v_uid is null then
    raise exception 'Not authenticated';
  end if;
  if p_platform not in ('LeetCode', 'Codeforces', 'CodeChef')
     or p_difficulty not in ('Easy', 'Medium', 'Hard')
     or v_lang not in ('python', 'cpp', 'java') then
    raise exception 'Invalid input';
  end if;
  if v_code is not null and char_length(v_code) > 50000 then
    raise exception 'Source code too large';
  end if;
  if p_catalog_problem_id is not null and not exists (
    select 1 from public.problem_catalog where id = p_catalog_problem_id and platform = p_platform and is_active
  ) then
    raise exception 'Catalog problem not found';
  end if;

  insert into public.problems (
    user_id, name, platform, difficulty, topic, subtopic, pattern, url, solved_date,
    catalog_problem_id, source_type, preferred_language, user_notes
  ) values (
    v_uid, trim(p_name), p_platform, p_difficulty, v_topic, v_subtopic, v_pattern,
    nullif(trim(coalesce(p_url, '')), ''), p_solved_date, p_catalog_problem_id,
    case when p_catalog_problem_id is null then 'manual' else 'catalog' end,
    v_lang,
    nullif(trim(coalesce(p_explanation, '')), '')
  )
  returning id into v_problem;

  if v_code is not null then
    insert into public.solution_snapshots (
      user_id, problem_id, snapshot_type, language, source_code, explanation, time_complexity, space_complexity
    ) values (
      v_uid, v_problem, 'original', v_lang, v_code, p_explanation, p_time_complexity, p_space_complexity
    )
    returning id into v_snapshot;

    update public.problems set initial_solution_snapshot_id = v_snapshot where id = v_problem;
  end if;

  for v_i in 1..10 loop
    insert into public.revisions (problem_id, user_id, revision_number, due_date, status)
    values (v_problem, v_uid, v_i, p_solved_date + v_intervals[v_i], 'pending');
  end loop;

  return jsonb_build_object('problemId', v_problem, 'snapshotId', v_snapshot);
end;
$$;

revoke all on function public.add_solved_problem_atomic(text, text, text, text, text, text, text, date, uuid, text, text, text, text, text) from public;
grant execute on function public.add_solved_problem_atomic(text, text, text, text, text, text, text, date, uuid, text, text, text, text, text) to authenticated;

commit;
