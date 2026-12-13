-- VYRALIO Phase 1: foundation schema.
-- Writes from the browser require an MFA-verified session (aal2).
-- Tables written only by Netlify Functions (service role) have RLS on and no write policies.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create policy profiles_select_own on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) and (select auth.jwt() ->> 'aal') = 'aal2')
  with check (id = (select auth.uid()));

create function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, split_part(new.email, '@', 1));
  return new;
end;
$$;
revoke execute on function private.handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- ---------------------------------------------------------------- projects
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete restrict,
  name text not null check (char_length(name) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9-]{2,60}$'),
  logo_path text,
  color_primary text check (color_primary ~ '^#[0-9a-fA-F]{6}$'),
  color_accent text check (color_accent ~ '^#[0-9a-fA-F]{6}$'),
  monthly_budget_cents bigint not null default 0 check (monthly_budget_cents >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_owner_id_idx on public.projects (owner_id);

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_members_user_id_idx on public.project_members (user_id);

alter table public.projects enable row level security;
alter table public.project_members enable row level security;

-- Membership helpers (security definer avoids recursive RLS on project_members).
create function private.is_member(p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.project_members
    where project_id = p_project and user_id = (select auth.uid())
  );
$$;
create function private.can_edit(p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.project_members
    where project_id = p_project and user_id = (select auth.uid()) and role in ('owner', 'editor')
  ) and (select auth.jwt() ->> 'aal') = 'aal2';
$$;
revoke execute on function private.is_member(uuid), private.can_edit(uuid) from public, anon;
grant execute on function private.is_member(uuid), private.can_edit(uuid) to authenticated;

create policy projects_select on public.projects
  for select to authenticated using ((select private.is_member(id)));
create policy projects_insert on public.projects
  for insert to authenticated
  with check (owner_id = (select auth.uid()) and (select auth.jwt() ->> 'aal') = 'aal2');
create policy projects_update on public.projects
  for update to authenticated using ((select private.can_edit(id))) with check ((select private.can_edit(id)));
create policy projects_delete on public.projects
  for delete to authenticated
  using (owner_id = (select auth.uid()) and (select auth.jwt() ->> 'aal') = 'aal2');

create policy members_select on public.project_members
  for select to authenticated using ((select private.is_member(project_id)));
-- Membership changes go through functions (service role) only.

create function private.add_owner_membership()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.project_members (project_id, user_id, role) values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;
revoke execute on function private.add_owner_membership() from public, anon, authenticated;
create trigger projects_add_owner after insert on public.projects
  for each row execute function private.add_owner_membership();

create function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end;
$$;
create trigger projects_touch before update on public.projects
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------- activity log (append-only, server writes)
create table public.activity_logs (
  id bigint generated always as identity primary key,
  project_id uuid references public.projects (id) on delete cascade,
  account_id uuid,
  actor_id uuid references public.profiles (id) on delete set null,
  action text not null,
  target text,
  meta jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index activity_logs_project_created_idx on public.activity_logs (project_id, created_at desc);
create index activity_logs_actor_created_idx on public.activity_logs (actor_id, created_at desc);
alter table public.activity_logs enable row level security;
create policy activity_logs_select on public.activity_logs
  for select to authenticated
  using (actor_id = (select auth.uid()) or (project_id is not null and (select private.is_member(project_id))));

-- ---------------------------------------------------------------- spend limits & API usage
create table public.spend_limits (
  project_id uuid not null references public.projects (id) on delete cascade,
  provider text not null check (provider in ('elevenlabs', 'tiktok_ads')),
  monthly_cap_cents bigint not null check (monthly_cap_cents >= 0),
  primary key (project_id, provider)
);
alter table public.spend_limits enable row level security;
create policy spend_limits_select on public.spend_limits
  for select to authenticated using ((select private.is_member(project_id)));
create policy spend_limits_write on public.spend_limits
  for all to authenticated using ((select private.can_edit(project_id))) with check ((select private.can_edit(project_id)));

create table public.api_usage (
  id bigint generated always as identity primary key,
  project_id uuid references public.projects (id) on delete cascade,
  provider text not null,
  operation text not null,
  units numeric not null default 0,
  cost_cents numeric not null default 0,
  created_at timestamptz not null default now()
);
create index api_usage_project_created_idx on public.api_usage (project_id, created_at desc);
alter table public.api_usage enable row level security;
create policy api_usage_select on public.api_usage
  for select to authenticated using (project_id is not null and (select private.is_member(project_id)));

-- ---------------------------------------------------------------- job queue (service role only)
create table public.jobs (
  id bigint generated always as identity primary key,
  type text not null,
  payload jsonb not null default '{}',
  run_at timestamptz not null default now(),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed', 'cancelled')),
  attempts int not null default 0,
  max_attempts int not null default 5,
  locked_by text,
  locked_at timestamptz,
  last_error text,
  idempotency_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jobs_ready_idx on public.jobs (run_at) where status = 'queued';
alter table public.jobs enable row level security; -- no policies: service role only
revoke all on public.jobs from anon, authenticated;

-- Claims up to p_limit due jobs atomically; stale locks (worker died) become claimable again.
create function private.claim_jobs(p_worker text, p_limit int default 5, p_stale interval default interval '15 minutes')
returns setof public.jobs language plpgsql security definer set search_path = '' as $$
begin
  return query
  update public.jobs j
     set status = 'running', locked_by = p_worker, locked_at = now(), attempts = j.attempts + 1, updated_at = now()
   where j.id in (
     select id from public.jobs
      where (status = 'queued' and run_at <= now())
         or (status = 'running' and locked_at < now() - p_stale)
      order by run_at
      limit p_limit
      for update skip locked
   )
  returning j.*;
end;
$$;
revoke execute on function private.claim_jobs(text, int, interval) from public, anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.claim_jobs(text, int, interval) to service_role;
