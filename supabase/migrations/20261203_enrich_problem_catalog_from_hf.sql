begin;

alter table public.problem_catalog
  add column if not exists statement text,
  add column if not exists examples jsonb not null default '[]'::jsonb,
  add column if not exists constraints jsonb not null default '[]'::jsonb,
  add column if not exists starter_code jsonb not null default '{}'::jsonb,
  add column if not exists visible_tests jsonb not null default '[]'::jsonb,
  add column if not exists hidden_tests jsonb not null default '[]'::jsonb,
  add column if not exists reference_solution text,
  add column if not exists solution_explanation text,
  add column if not exists entry_point text,
  add column if not exists dataset_source text;

commit;
