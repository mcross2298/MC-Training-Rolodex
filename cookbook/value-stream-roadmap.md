# Value stream audit: from a planned dinner to every screen

Opened 2026-12-25. One PR. The owner asked for the audit the workout and finance
apps have had: follow each figure from the tap it starts as to every screen that
shows it, replay it on made-up cooks, and fix the engine rather than the screen.
The map itself is a private artifact. No real food or cooking record belongs in
this file, a commit or a PR.

## Decisions on record (owner, 2026-12-25)

| Question | Answer |
|---|---|
| Depth | Map every flow, fix the clear bugs, then rehearse a made-up cook's weeks on real pages, with two phones and bad signal. |
| Data | Made-up cooks first, then one read-only look at the synced copy. |
| A new week | On Monday last week's plan moves to Past weeks by itself and Home offers a new draft. Reuse brings any week back. |
| "Cooked it" on a recipe | If the recipe is planned today and not logged, it logs that meal: plan, cook log and tracker, once. If not planned, as before. |
| A plan made on a weekend | With nothing planned this week it is for next week. If this week still has a plan, you are editing this week. |
| A draft made midweek | Today through Sunday. |
| Protein left | Subtracts what is logged and what is still planned today, and says so. |
| Recap | Monday to Sunday. Sunday recaps this week, Monday the week just ended. One dismissal covers both days. |
| A meal ticked late | It counts for its planned day, in the cook log, tracker and macro history. |
| The planner's goal bar | A third of a day's goals for each planned meal, not seven full days. |

## Fixed

| # | What happened | Now | Held by |
|---|---|---|---|
| 1 | An evening cook was dated the next day (the UTC date), so streaks lost days and the recap missed them. | The phone's own date, everywhere. | `test-mc-plan.js`, rehearsal `week` |
| 2 | Last week's plan came back on Monday, ticks and all. | A plan carries its week (`weekOf`) and is filed when the week ends, also in an app left open. | rehearsal `monday`, `midnight` |
| 3 | A plan made on Sunday for the week ahead showed next Sunday's dinner as today's. | It is dated for next week and waits for Monday. | rehearsal `weekend` |
| 4 | A Thursday draft filled Monday to Wednesday too. | Today through Sunday. | rehearsal `midweek` |
| 5 | A new draft dropped the dinners already logged this week. | They stay, and their slots are not filled again. | rehearsal `midweek` |
| 6 | "Cooked it" on the recipe and Log on Home made two cooks of one dinner. | One meal, one cook, one plate, from any of the three places. | rehearsal `week` |
| 7 | Logging a recipe to the tracker and then ticking its meal counted it twice. | The entry already there is taken as the meal's. | rehearsal `week` |
| 8 | Swapping a logged meal left the old dish in the tracker, cook log and macro history, and its title and macros on the plan. | All four follow the swap. | rehearsal `swap` |
| 9 | Macros were read from the 2-serving tier only. 102 of the 189 recipes Plan my week can pick have none, so they scored 0 kcal in Macro mode and in "similar" swaps. | The tier asked for, then the native one, then any. | `test-mc-plan.js` |
| 10 | A recipe with no macros was logged as 0 kcal. | It is not logged to the tracker as a zero. | `test-mc-plan.js` |
| 11 | "Protein left" ignored a lunch still on today's plan. | Logged plus planned, and it says so. | rehearsal `protein` |
| 12 | The recap covered a rolling 7 days, came back on Monday after a Sunday dismissal, and counted from a week that moved. | Monday to Sunday, one dismissal. | rehearsal `monday` |
| 13 | "Last cooked today" for a dinner at 9 pm the night before. | Calendar days. | `test-mc-plan.js`, rehearsal `week` |
| 14 | A grocery row in the cart hid the extra a meal added later needed. | The row opens again. | rehearsal `shopping` |
| 15 | Two recipes that each need a packet listed "1 packet". | "2 packets". | `test-mc-grocery.js` |
| 16 | "1-2 cups" and "1/4 cup + 1 tbsp" were listed as words and never added up. | A range buys its high end; sums add. | `test-mc-grocery.js` |
| 17 | Nine items (butter, lemon juice, salsa…) sat in two store categories, so one item made two rows. | One category each; 37 recipe lines corrected. | `validate-recipes.js` |
| 18 | "1-2 peppers" and "2" chipotle peppers in adobo were two rows. | One count. | `test-mc-units.js` |
| 19 | The Plan tab said "0 grocery items" until the Grocery tab had been opened. | The count, once the ingredients have loaded. | rehearsal `shopping` |
| 20 | A phone left open wrote its old copy over what another phone had just synced. | A row is written only if it is the one last read; if not: read, merge, try again. | rehearsal `phones`, `test-mc-sync-merge.js` |
| 21 | Sync read the account once per page, so a phone left open never caught up. | Again on return, after a minute. | rehearsal `typing` |
| 22 | Merging two copies of a plan dropped its dates. | Kept; two different weeks never mix, the older one is filed. | `test-mc-sync-merge.js` |
| 23 | One dinner logged on two phones without signal was two cooks. | One. | rehearsal `phones` |
| 24 | Un-ticking a meal, or removing one with no signal before the app closed, was undone by the next sync. | Removals hold across page loads. | rehearsal `phones`, `test-mc-sync-merge.js` |
| 25 | An app update, or news from another phone, reloaded the page over a half-typed recipe (#217). | It waits until the form is closed. | rehearsal `typing`, `smoke-test.js` |
| 26 | The kitchen card said nothing is sent anywhere, also to a signed-in cook. | It says where the log is kept. | `smoke-test.js` |
| 27 | Ticking Monday's dinner on Wednesday logged it on Wednesday. | On its planned day. | rehearsal `late`, `test-mc-plan.js` |
| 28 | A week of dinners was held against seven full days of goals, so it always looked far short. | Against those meals' share. | rehearsal `late`, `test-mc-plan.js` |

## Rules to know

- A plan is for one week. `MCPlan.weekOf()` is the only reader of which.
- A logged meal lives in four stores: the plan, `:cooked`, the tracker and
  `:mealplan:macrohistory`. Go through `MCPlan`; never write one of them alone.
- A cook entry with `meal` belongs to a planned meal, and its tracker entry is
  `pm-<uid>`. That is what lets two phones agree.
- A day is the phone's own date. A late tick is dated by `MCPlan.eatenAt()`.
- Two phones with plans for different weeks: the later week stands, the other
  goes to Past weeks.

## Known and left

| What | Why |
|---|---|
| The workout app's "today's meals" (`mc-bridge.js`) matches by weekday only, so on a weekend it can show next week's dinner as today's, and last week's until the Cookbook is opened. | Shared file, owned by 4-Weeks-to-Open-. It should read `weekOf`. |
| A tracker entry removed or changed on one phone can come back from the other. | `mergeMacros()` is shared by both apps and unions entries. Needs one change in both. |
| "Remove from phone" when signing out never appears here: the Cookbook has neither the dialog nor the clearing code it calls. Signing in with a different account on the same phone would mix the two. | Found by reading; not run. Needs its own change. |
| A recipe added on Saturday while this week's plan is still running is filed with this week on Monday. | Follows the weekend decision above. |

## Not tested

A real iPhone, two real phones, and the live account service. The rehearsal runs
in Chromium with a stand-in for the account.
