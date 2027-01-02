-- Kitchen timer alerts on a locked phone (docs/timer-alerts-roadmap.md).
-- One row per running timer, holding the one phone that started it. Written
-- and read only by the kitchen-timer-push Edge Function (service role).
-- Run once, AFTER the function is deployed. Safe to re-run. The project is
-- shared with 4-Weeks-to-Open-; nothing here touches its tables or jobs.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.kitchen_timer_push (
  user_id   uuid        not null references auth.users on delete cascade,
  timer_id  text        not null,
  token     uuid        not null unique,
  fire_at   timestamptz not null,
  endpoint  text        not null,
  p256dh    text        not null,
  auth      text        not null,
  title     text        not null,
  body      text        not null,
  url       text        not null,
  tag       text        not null,
  primary key (user_id, timer_id)
);
create index if not exists kitchen_timer_push_fire_at on public.kitchen_timer_push (fire_at);

-- RLS on with NO policy, and no grant either: no client role can see a row.
alter table public.kitchen_timer_push enable row level security;
revoke all on public.kitchen_timer_push from anon, authenticated;

-- Every minute, wake the function for each timer due in the next 75 seconds;
-- it sleeps to the exact second. With no timer due this calls nothing. The
-- row's unguessable token is the authorisation, so no secret is needed.
select cron.unschedule('kitchen-timer-push')
 where exists (select 1 from cron.job where jobname = 'kitchen-timer-push');
select cron.schedule('kitchen-timer-push', '* * * * *', $job$
  select net.http_post(
    url := 'https://dhlxmoyjfxohbeiexwnr.supabase.co/functions/v1/kitchen-timer-push',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := jsonb_build_object('action', 'fire', 'token', token)
  ) from public.kitchen_timer_push where fire_at < now() + interval '75 seconds'
$job$);

-- A job that runs every minute logs 1,440 rows a day: keep two days of its own
-- log, and drop any timer nothing delivered.
select cron.unschedule('kitchen-timer-push-tidy')
 where exists (select 1 from cron.job where jobname = 'kitchen-timer-push-tidy');
select cron.schedule('kitchen-timer-push-tidy', '41 8 * * *', $job$
  delete from cron.job_run_details where end_time < now() - interval '2 days'
     and jobid in (select jobid from cron.job where jobname like 'kitchen-timer-push%');
  delete from public.kitchen_timer_push where fire_at < now() - interval '1 hour';
$job$);

-- ROLLBACK:
--   select cron.unschedule('kitchen-timer-push');
--   select cron.unschedule('kitchen-timer-push-tidy');
--   drop table public.kitchen_timer_push;
