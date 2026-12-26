# Kitchen timer alerts on a locked phone

Opened 2026-12-23. A timer could only ring while the app was open; on a locked
iPhone it reported itself as done when the app was next opened.

## Decisions on record (owner, 2026-12-23)

Chosen from mock-ups of the real Cooking Mode screen
(private artifact: https://claude.ai/artifact/HS829Cf3sESDHMDpq7HJmJ).

| Question | Answer |
|---|---|
| When it alerts | Once, when the timer ends. No early warning. |
| How it is offered | Asked once, under the first running timer; the 👤 sheet changes the answer later. |

## How it works

- `mc-timer-push.js` hands each running timer to the `kitchen-timer-push` Edge
  Function with this phone's push address, and takes it back on pause or clear.
- `supabase/kitchen-timer-push.sql` holds one row per timer. A `pg_cron` job
  checks once a minute and calls the function only when a timer is due within
  75 seconds; the function sleeps to the exact second.
- Only the phone that started the timer is alerted. It does not use MC
  Training's `push_subscriptions`, so workout pushes never arrive from the
  Cookbook and nothing that app uses changes.
- Needs a signed-in account and, on an iPhone, the Home Screen app.

## To go live (owner's yes needed first)

1. Deploy the function: `kitchen-timer-push`, `verify_jwt` false. It uses the
   `VAPID_*` secrets the project already has.
2. Run `supabase/kitchen-timer-push.sql` once.
3. Merge the app change. Merged first, the app would offer an alert it cannot
   keep, and say so under the timer.
4. Try a two-minute timer on a real locked phone. No gate can check that.
