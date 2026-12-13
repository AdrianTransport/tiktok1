-- RLS tests for Phase 2. Run after rls.sql (reuses users A and B and A's project "vyralio").
\set ON_ERROR_STOP on
reset role;
-- service role connects an account for A's project and stores tokens
set role service_role;
insert into public.tiktok_accounts (project_id, open_id, display_name, status)
  select id, 'open-1', 'cristianweb.ro', 'active' from public.projects where slug = 'vyralio';
insert into public.tiktok_tokens (account_id, access_token_enc, refresh_token_enc, access_expires_at, refresh_expires_at)
  select id, 'enc-a', 'enc-r', now() + interval '2 hours', now() + interval '180 days' from public.tiktok_accounts;
insert into public.oauth_states (state, user_id, project_id, expires_at)
  select repeat('s', 43), '00000000-0000-0000-0000-00000000000a', id, now() + interval '10 minutes' from public.projects where slug = 'vyralio';
reset role;

-- user A (aal2) sees the account, never tokens or states
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal2"}', false);
do $$ begin
  if (select count(*) from public.tiktok_accounts) <> 1 then raise exception 'owner cannot see account'; end if;
  begin perform 1 from public.tiktok_tokens; raise exception 'tokens readable by authenticated';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.oauth_states; raise exception 'oauth states readable by authenticated';
  exception when insufficient_privilege then null; end;
end $$;

-- user A cannot insert/update accounts directly (functions only)
do $$ begin
  begin
    insert into public.tiktok_accounts (project_id, open_id) select id, 'x' from public.projects limit 1;
    raise exception 'direct account insert allowed';
  exception when insufficient_privilege then null; end;
  update public.tiktok_accounts set status = 'revoked';
  if exists (select 1 from public.tiktok_accounts where status = 'revoked') then raise exception 'direct account update allowed'; end if;
end $$;

-- user A (aal2) can create a group and add own account
insert into public.account_groups (project_id, name) select id, 'Betreuung' from public.projects where slug = 'vyralio';
insert into public.account_group_members (group_id, account_id)
  select g.id, a.id from public.account_groups g, public.tiktok_accounts a;
do $$ begin
  if (select count(*) from public.account_group_members) <> 1 then raise exception 'group membership failed'; end if;
end $$;

-- with aal1, group writes are blocked
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal1"}', false);
do $$ begin
  begin
    insert into public.account_groups (project_id, name) select id, 'aal1-group' from public.projects where slug = 'vyralio';
    raise exception 'aal1 group insert allowed';
  exception when insufficient_privilege then null; end;
end $$;

-- user B sees nothing and cannot attach A's account to B's group
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","aal":"aal2"}', false);
insert into public.projects (owner_id, name, slug) values ('00000000-0000-0000-0000-00000000000b', 'B', 'b-project');
insert into public.account_groups (project_id, name) select id, 'B group' from public.projects where slug = 'b-project';
do $$ begin
  if (select count(*) from public.tiktok_accounts) <> 0 then raise exception 'B can see A accounts'; end if;
  if (select count(*) from public.account_groups) <> 1 then raise exception 'B group visibility wrong'; end if;
  begin
    insert into public.account_group_members (group_id, account_id)
      select (select id from public.account_groups), (select id from public.tiktok_accounts limit 1);
    raise exception 'cross-project group membership allowed';
  exception when insufficient_privilege or not_null_violation then null; end;
end $$;
reset role;

-- B cannot attach A's account even knowing its id
set role service_role;
create temp table ids as select (select id from public.tiktok_accounts) acc;
grant select on ids to authenticated;
reset role;
set role authenticated;
do $$ begin
  begin
    insert into public.account_group_members (group_id, account_id)
      select (select id from public.account_groups), (select acc from ids);
    raise exception 'cross-project group membership allowed (known id)';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- deleting an account cascades its tokens
set role service_role;
delete from public.tiktok_accounts;
do $$ begin
  if (select count(*) from public.tiktok_tokens) <> 0 then raise exception 'tokens not cascaded'; end if;
end $$;
reset role;
select 'PHASE 2 RLS TESTS PASSED' as result;
