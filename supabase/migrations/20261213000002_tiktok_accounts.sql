-- VYRALIO Phase 2: TikTok multi-account manager.
-- Tokens and OAuth states are service-role only (RLS on, no policies, privileges revoked).

-- ---------------------------------------------------------------- accounts
create table public.tiktok_accounts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  open_id text not null,
  username text,
  display_name text,
  avatar_url text,
  bio_description text,
  profile_deep_link text,
  is_verified boolean,
  granted_scopes text[] not null default '{}',
  status text not null default 'active' check (status in ('active', 'needs_reauth', 'revoked')),
  status_reason text,
  follower_count bigint,
  following_count bigint,
  likes_count bigint,
  video_count bigint,
  stats_synced_at timestamptz,
  connected_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, open_id)
);
create index tiktok_accounts_project_idx on public.tiktok_accounts (project_id);
create trigger tiktok_accounts_touch before update on public.tiktok_accounts
  for each row execute function private.touch_updated_at();

alter table public.tiktok_accounts enable row level security;
create policy tiktok_accounts_select on public.tiktok_accounts
  for select to authenticated using ((select private.is_member(project_id)));
-- Insert/update/delete only through functions (service role): they talk to TikTok and keep tokens in sync.

-- activity_logs.account_id now has a real target
alter table public.activity_logs
  add constraint activity_logs_account_fk foreign key (account_id) references public.tiktok_accounts (id) on delete set null;
create index activity_logs_account_created_idx on public.activity_logs (account_id, created_at desc);

-- ---------------------------------------------------------------- tokens (service role only)
create table public.tiktok_tokens (
  account_id uuid primary key references public.tiktok_accounts (id) on delete cascade,
  access_token_enc text not null,
  refresh_token_enc text not null,
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz not null,
  refresh_lock_until timestamptz,
  last_refreshed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index tiktok_tokens_access_expiry_idx on public.tiktok_tokens (access_expires_at);
alter table public.tiktok_tokens enable row level security;
revoke all on public.tiktok_tokens from anon, authenticated;

-- ---------------------------------------------------------------- OAuth state (one-time, service role only)
create table public.oauth_states (
  state text primary key check (char_length(state) >= 43),
  user_id uuid not null references public.profiles (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  reconnect_account_id uuid references public.tiktok_accounts (id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index oauth_states_expires_idx on public.oauth_states (expires_at);
alter table public.oauth_states enable row level security;
revoke all on public.oauth_states from anon, authenticated;

-- ---------------------------------------------------------------- groups
create table public.account_groups (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (project_id, name)
);
create index account_groups_project_idx on public.account_groups (project_id);

create table public.account_group_members (
  group_id uuid not null references public.account_groups (id) on delete cascade,
  account_id uuid not null references public.tiktok_accounts (id) on delete cascade,
  primary key (group_id, account_id)
);
create index account_group_members_account_idx on public.account_group_members (account_id);

alter table public.account_groups enable row level security;
alter table public.account_group_members enable row level security;

create policy account_groups_select on public.account_groups
  for select to authenticated using ((select private.is_member(project_id)));
create policy account_groups_write on public.account_groups
  for all to authenticated using ((select private.can_edit(project_id))) with check ((select private.can_edit(project_id)));

-- Group membership: group and account must belong to the same project the caller can edit.
create function private.group_account_same_project(p_group uuid, p_account uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from public.account_groups g
      join public.tiktok_accounts a on a.project_id = g.project_id
     where g.id = p_group and a.id = p_account
  );
$$;
create function private.group_project(p_group uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select project_id from public.account_groups where id = p_group;
$$;
revoke execute on function private.group_account_same_project(uuid, uuid), private.group_project(uuid) from public, anon;
grant execute on function private.group_account_same_project(uuid, uuid), private.group_project(uuid) to authenticated;

create policy account_group_members_select on public.account_group_members
  for select to authenticated using ((select private.is_member(private.group_project(group_id))));
create policy account_group_members_insert on public.account_group_members
  for insert to authenticated
  with check (
    (select private.can_edit(private.group_project(group_id)))
    and (select private.group_account_same_project(group_id, account_id))
  );
create policy account_group_members_delete on public.account_group_members
  for delete to authenticated using ((select private.can_edit(private.group_project(group_id))));

-- ---------------------------------------------------------------- statistics
create table public.tiktok_account_stats_daily (
  account_id uuid not null references public.tiktok_accounts (id) on delete cascade,
  day date not null,
  follower_count bigint,
  following_count bigint,
  likes_count bigint,
  video_count bigint,
  primary key (account_id, day)
);
alter table public.tiktok_account_stats_daily enable row level security;

create table public.tiktok_videos (
  id text not null,
  account_id uuid not null references public.tiktok_accounts (id) on delete cascade,
  title text,
  cover_image_url text,
  share_url text,
  duration int,
  created_at_tiktok timestamptz,
  view_count bigint,
  like_count bigint,
  comment_count bigint,
  share_count bigint,
  synced_at timestamptz not null default now(),
  primary key (account_id, id)
);
create index tiktok_videos_account_created_idx on public.tiktok_videos (account_id, created_at_tiktok desc);
alter table public.tiktok_videos enable row level security;

create function private.account_project(p_account uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select project_id from public.tiktok_accounts where id = p_account;
$$;
revoke execute on function private.account_project(uuid) from public, anon;
grant execute on function private.account_project(uuid) to authenticated;

create policy stats_daily_select on public.tiktok_account_stats_daily
  for select to authenticated using ((select private.is_member(private.account_project(account_id))));
create policy videos_select on public.tiktok_videos
  for select to authenticated using ((select private.is_member(private.account_project(account_id))));
