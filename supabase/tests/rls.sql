-- RLS tests for the foundation migration. Run after supabase/tests/stub.sql + migrations on a throwaway DB.
-- Fails (raises) on the first broken expectation.
\set ON_ERROR_STOP on
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@test.local'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test.local');

-- profiles were created by the trigger
do $$ begin
  if (select count(*) from public.profiles) <> 2 then raise exception 'profile trigger failed'; end if;
end $$;

-- user A, password only (aal1): cannot create a project
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal1"}', false);
do $$ begin
  begin
    insert into public.projects (owner_id, name, slug) values ('00000000-0000-0000-0000-00000000000a', 'X', 'x-aal1');
    raise exception 'aal1 insert should have been blocked';
  exception when insufficient_privilege then null;
  end;
end $$;

-- user A with MFA (aal2): can create; becomes owner member
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","aal":"aal2"}', false);
-- the app inserts with RETURNING (supabase-js .select()), which must not trip the SELECT policy
insert into public.projects (owner_id, name, slug) values ('00000000-0000-0000-0000-00000000000a', 'VYRALIO', 'vyralio') returning id;
do $$ begin
  if (select count(*) from public.projects) <> 1 then raise exception 'owner cannot see own project'; end if;
  if (select role from public.project_members limit 1) <> 'owner' then raise exception 'owner membership missing'; end if;
end $$;

-- user A cannot create a project owned by B
do $$ begin
  begin
    insert into public.projects (owner_id, name, slug) values ('00000000-0000-0000-0000-00000000000b', 'Y', 'y-spoof');
    raise exception 'spoofed owner insert should have been blocked';
  exception when insufficient_privilege then null;
  end;
end $$;

-- user A cannot add members directly
do $$ begin
  begin
    insert into public.project_members (project_id, user_id, role)
      select id, '00000000-0000-0000-0000-00000000000b', 'editor' from public.projects limit 1;
    raise exception 'direct membership insert should have been blocked';
  exception when insufficient_privilege then null;
  end;
end $$;

-- user B sees nothing of A
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000b","aal":"aal2"}', false);
do $$ begin
  if (select count(*) from public.projects) <> 0 then raise exception 'B can see A project'; end if;
  if (select count(*) from public.project_members) <> 0 then raise exception 'B can see A members'; end if;
  if (select count(*) from public.profiles) <> 1 then raise exception 'B can see other profiles'; end if;
  update public.projects set name = 'hacked';
  if exists (select 1 from public.projects) then raise exception 'B update leaked'; end if;
end $$;

-- authenticated cannot touch the job queue or the claim function
do $$ begin
  begin
    perform 1 from public.jobs;
    raise exception 'authenticated can read jobs';
  exception when insufficient_privilege then null;
  end;
  begin
    perform private.claim_jobs('x');
    raise exception 'authenticated can claim jobs';
  exception when insufficient_privilege then null;
  end;
end $$;

-- anon sees nothing
reset role;
set role anon;
do $$ begin
  begin
    if (select count(*) from public.projects) <> 0 then raise exception 'anon can see projects'; end if;
  exception when insufficient_privilege then null;
  end;
end $$;

-- service role can enqueue and claim; a job is claimed once; stale lock is reclaimed
reset role;
set role service_role;
insert into public.jobs (type, idempotency_key) values ('refresh_tokens', 'k1');
do $$ declare n int; begin
  select count(*) into n from private.claim_jobs('w1');
  if n <> 1 then raise exception 'claim failed'; end if;
  select count(*) into n from private.claim_jobs('w2');
  if n <> 0 then raise exception 'job claimed twice'; end if;
  update public.jobs set locked_at = now() - interval '1 hour';
  select count(*) into n from private.claim_jobs('w3');
  if n <> 1 then raise exception 'stale job not reclaimed'; end if;
end $$;
reset role;
select 'RLS TESTS PASSED' as result;
