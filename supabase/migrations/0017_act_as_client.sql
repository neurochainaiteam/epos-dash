-- 0017_act_as_client.sql — PHASE 3: let a NeuroChain platform admin "act as" one
-- client and see ONLY that client's dashboard, without changing a single query.
-- Because every wall calls app_org_access()/current_org_id(), redefining those
-- functions changes behaviour everywhere at once. A non-platform-admin's
-- acting_org_id is always ignored, so this can never be used to escape a tenant.
begin;

-- Which client a platform admin is currently viewing (null = not acting).
alter table public.profiles add column if not exists acting_org_id uuid references public.organizations(id);

-- Acting org is honoured ONLY for platform admins; ignored for everyone else.
create or replace function public.acting_org_id() returns uuid
  language sql stable security definer set search_path = public as $fn$
  select case when public.is_platform_admin()
    then (select acting_org_id from public.profiles where id = auth.uid())
    else null end
$fn$;

-- Your effective org: the client you're acting as (platform admin) else your own.
create or replace function public.current_org_id() returns uuid
  language sql stable security definer set search_path = public as $fn$
  select coalesce(public.acting_org_id(), (select org_id from public.profiles where id = auth.uid()))
$fn$;

-- Reachable if it's your current org; OR you're a platform admin NOT acting as a
-- specific client (so an idle super-admin can see across for the Clients list).
create or replace function public.app_org_access(row_org uuid) returns boolean
  language sql stable security definer set search_path = public as $fn$
  select (row_org is not null and row_org = public.current_org_id())
      or (public.is_platform_admin() and public.acting_org_id() is null)
$fn$;

-- RPC the app calls to enter (target = org id) or exit (target = null) a client.
create or replace function public.set_acting_org(target uuid) returns void
  language plpgsql security definer set search_path = public as $fn$
begin
  if not public.is_platform_admin() then
    raise exception 'Not authorised: platform admins only';
  end if;
  if target is not null and not exists (select 1 from public.organizations where id = target) then
    raise exception 'Unknown organisation';
  end if;
  update public.profiles set acting_org_id = target where id = auth.uid();
end $fn$;
grant execute on function public.set_acting_org(uuid) to authenticated;

commit;
