-- INSERT ... RETURNING checks the SELECT policy before the owner-membership trigger row is visible.
-- Let owners see their own projects directly.
drop policy projects_select on public.projects;
create policy projects_select on public.projects
  for select to authenticated
  using (owner_id = (select auth.uid()) or (select private.is_member(id)));
