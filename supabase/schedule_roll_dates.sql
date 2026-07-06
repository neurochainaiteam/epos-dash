-- ---------------------------------------------------------------------------
-- Server-side DAILY seed-date roll via pg_cron. Runs regardless of whether the
-- Mac / SSD is on, so the dashboard never goes blank. Pure-SQL equivalent of
-- supabase/roll_dates_to_today.mjs: shifts each operational table so its newest
-- row = current_date (uniform block shift → relationships preserved, no
-- unique-constraint collisions). Idempotent (delta 0 = no-op).
--
-- One-time setup: paste into Supabase → SQL Editor and run.
-- ---------------------------------------------------------------------------

create extension if not exists pg_cron;

create or replace function public.roll_seed_dates_to_today()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  t     text;
  delta int;
  tbls  text[] := array[
    'daily_snapshots','hourly_revenue','best_sellers','orders',
    'bookings','waste_log','call_log','expenses'
  ];
begin
  foreach t in array tbls loop
    execute format('select (current_date - max(date))::int from public.%I', t) into delta;
    if delta is not null and delta <> 0 then
      execute format('update public.%I set date = date + (%s)', t, delta);
    end if;
  end loop;
end
$$;

-- (Re)schedule daily at 00:05 UTC. Unschedule any prior job of the same name.
do $$ begin
  perform cron.unschedule('roll-seed-dates-daily');
exception when others then null; end $$;

select cron.schedule('roll-seed-dates-daily', '5 0 * * *', $$select public.roll_seed_dates_to_today();$$);

-- Verify:  select * from cron.job where jobname = 'roll-seed-dates-daily';
-- Run now: select public.roll_seed_dates_to_today();
-- Remove:  select cron.unschedule('roll-seed-dates-daily');
