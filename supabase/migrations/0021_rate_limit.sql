-- 0021_rate_limit.sql — PHASE 5: simple per-user rate limiting for the Edge
-- Functions (invite-user, provision-client), on top of Supabase's platform limits.
-- A tiny log table + a SECURITY DEFINER checker that the functions call with the
-- caller's token: it logs the attempt and returns false once the caller exceeds
-- `p_max` actions within `p_window` seconds.
begin;

create table if not exists public.rate_events (
  id      bigint generated always as identity primary key,
  user_id uuid not null,
  action  text not null,
  at      timestamptz not null default now()
);
create index if not exists rate_events_lookup_idx on public.rate_events (user_id, action, at);
alter table public.rate_events enable row level security;  -- no policies: only the SECURITY DEFINER fn / service-role touch it

create or replace function public.rate_limit_ok(p_action text, p_max int, p_window int) returns boolean
  language plpgsql security definer set search_path = public as $fn$
declare cnt int;
begin
  if auth.uid() is null then return true; end if;   -- service-role / server context: not limited
  select count(*) into cnt from public.rate_events
    where user_id = auth.uid() and action = p_action and at > now() - make_interval(secs => p_window);
  if cnt >= p_max then return false; end if;
  insert into public.rate_events (user_id, action) values (auth.uid(), p_action);
  -- opportunistic cleanup of old rows for this user/action
  delete from public.rate_events where user_id = auth.uid() and action = p_action and at < now() - make_interval(secs => p_window * 5);
  return true;
end $fn$;
grant execute on function public.rate_limit_ok(text, int, int) to authenticated;

commit;
