/* Quick Tour content — the slides themselves, and the one function that turns
   a slide into markup.

   These were inline in quick-tour.html until quick-tour-full.html existed. Data
   and renderer ship together on purpose: the renderer is the only reader of a
   slide's shape, so a field added to one and not the other is the drift worth
   preventing, and both pages now get it from the same place.

   Each slide: {eyebrow, title, tagline, scene:{glyph,caption,color,glow},
   narration, steps:[], finish?:[], tip?, cta?:{label,name,href,ico}, last?} */
(function () {
  'use strict';

  const SLIDES = [
    {
      eyebrow:'Welcome',
      title:"Welcome to MC Training",
      tagline:"Your pocket gym — programs, set logging, PRs, and custom workouts, all offline-ready. This 3-minute tour gets you moving with zero guesswork.",
      scene:{glyph:'💪',caption:'12 programs · 500+ exercises · set & PR tracking · macro tracker',color:'rgba(212,175,55,0.3)',glow:'rgba(212,175,55,0.14)'},
      narration:"Welcome in. Whether you came to lift heavy, chase a pump, build your own session, or track your macros — everything lives one or two taps from your dashboard. Swipe or hit Next, and I'll walk you through it.",
      steps:[
        {tx:"Use <span class='tap'>Next →</span> / <b>← Back</b> below, the dots, or swipe left/right."},
        {tx:"Tap any gold <span class='tap'>Open it</span> card to jump straight into the real screen and try it live."},
        {tx:"Rather read it all at once? <b>The whole tour — every step on one page</b> is linked at the top, and the <b>Executive Summary</b> beside it exports to PDF."},
      {tx:"Hit <b>Skip</b> anytime — you can relaunch this tour from the dashboard's <b>Quick Tour</b> tile whenever you want."}
      ]
    },
    {
      eyebrow:'Module 1 · Home base',
      title:"Your Dashboard at a glance",
      tagline:"The dashboard is your hub. Three zones, one bottom tab bar — learn these and you can reach anything.",
      scene:{glyph:'⚡',caption:'Current Program · Training Tools · bottom tabs',color:'rgba(212,175,55,0.3)',glow:'rgba(212,175,55,0.14)'},
      narration:"Start at the top: your Current Program hero card, with the search icon right beside the calendar and theme toggle. Below the hero, the Training Tools grid — Exercise Library, Build Your Own, Quick Pump, Program Builder, Program Guide, Max-Out Calculator, Stats, MC Wrapped, and this tour. And pinned to the bottom: Dashboard, Programs, Conditioning, Nutrition and History. That bar is the same on every screen and follows you everywhere.",
      steps:[
        {tx:"<b>Top-right — Search:</b> tap the 🔍 icon on any tab to search your own lifts (each with your last and best set), every program, the conditioning routines and the full exercise catalog at once — tap a result to jump straight there."},
        {tx:"<b>Top — Current Program:</b> the program you've pinned shows here with its splits. Its card breathes with a soft glow in the program's colour, the one card on the app that moves, so you can always spot what you're running."},
        {tx:"<b>Just below it:</b> two quiet rows, <b>Trained this week</b> and <b>Last session</b> (date and sets). Tap Last session to open your logs."},
        {tx:"<b>Middle — Training Tools:</b> Exercise Library, Build Your Own, Quick Pump, Program Builder, Program Guide, Max-Out Calculator, Stats and MC Wrapped (plus this Quick Tour). Your workout history is <span class='tap'>History</span> in the bottom bar."},
        {tx:"<b>Bottom tabs:</b> <span class='tap'>Dashboard</span> · <span class='tap'>Programs</span> · <span class='tap'>Conditioning</span> · <span class='tap'>Nutrition</span> · <span class='tap'>History</span> — the same five on every screen, always one tap away. The tab you're on is lit in gold. <b>Stats</b> is in Training Tools here, and at the top of History."},
        {tx:"<b>A finished workout</b> (tap one in History) shows every lift beside the <b>last time</b> you did it — top set, total reps, and how much the top weight moved. Tap the line to open that earlier workout, or the lift's name to open its history."},
        {tx:"If your coach uses PM Mode to assign you a program or macro goals, a <b>🎯 “Your coach has a suggestion”</b> card appears here — tap Accept to apply it, or ✕ to dismiss. Nothing changes on your account unless you tap Accept."},
        {tx:"<b>🍳 Recipes:</b> tap the utensils icon next to the theme toggle to open Mike's Cookbook — recipes, meal planning, and the same macro tracker, without leaving your workout flow."},
        {tx:"Signed in with your week planned in Mike's Cookbook? A compact <b>Today strip</b> appears just below Current Program — today's planned meals and your calorie goal in one glance. Tap it to jump straight into Nutrition."},
        {tx:"<b>Weekly pulse strip:</b> a one-line readout below your Programs rail — your overall <b>readiness</b> % (averaged recovery across every muscle group, color-coded green/amber/red) and how many workouts you've logged this week. Tap it to jump into Stats for the full breakdown. Appears once you've logged a session or two; nothing to set up."},
        {tx:"<b>Exercise freshness dots:</b> a small colored dot shows up next to an exercise's name on any workout page — green fresh, amber still recovering, red recently hammered — built from your actual logged sets and how long ago you trained that muscle."},
        {tx:"<b>Stats → Weekly Review:</b> tap into Stats for the full picture. A switch at the top splits it into <b>This week</b>, <b>Strength</b> (PRs, maxes, tonnage) and <b>Body</b> (Muscle Map, bodyweight). This week shows Workouts/Sets/Tonnage/PRs for any week, a 7-day spark, the sets you did per muscle, and your Consistency heatmap. Browse ‹ › to step through past weeks. Each of the four figures shows your <b>normal week</b> under it — the average of the up to six weeks with training before it, once there are three — and <b>opens when you tap it</b>: the workouts, the sets and tonnage per muscle, or each PR and the weight it beat. For a finished week, <b>What moved it</b> shows which muscles took the tonnage above or below normal."},
        {tx:"<b>History calendar:</b> tap the 📅 on Home's top bar. Each day you trained has a green bar along its bottom, darker the more sets you did (against your busiest day in the last 90 days). A dot means you logged sets but didn't finish the workout. Tap a day to list its workouts, and tap a workout to open it."},
        {tx:"<b>Stats → In the Gym:</b> how quickly a workout gets going, week by week — the typical seconds from opening a workout to your first ticked set (the target is under 30), and how many taps a set takes when you accept the suggested load unchanged (the target is one). It counts only time and taps, never which screen, on each phone, added together."},
        {tx:"<b>Stats → Muscle Map:</b> under <b>Body</b> on the same Stats page, a front/back body map replaces the old bar list — toggle <b>Recovery</b> (today's recovery % per muscle group) or <b>Volume</b> (last 30 days' sets per group). In <b>Recovery</b> mode, tap a muscle chip to see what its figure is made of: when you last trained it, how many sets, how many went to failure, when it reads fresh again, and the lifts that loaded it — tap a lift for its history. It's an estimate, and the sheet says how it's worked out. In <b>Volume</b> mode a chip jumps into that muscle's most-trained exercise. Under <b>Strength</b>, the PR Timeline shows your latest five (tap <b>All PRs</b> for the rest); tap any record there or in <b>Verified Maxes</b> to open that lift's history."},
        {tx:"<b>Daily Vitals:</b> a teal strip on the dashboard — tap <b>Log</b> to enter resting heart rate, sleep hours, and a 1–5 readiness rating (all optional, a few taps, no keyboard needed for two of the three). It builds its own Recovery Score ring, shown right there and inside the pre-session Readiness Brief (see Module 3b). Tap the ring to see how the score is worked out from your entry. The score counts an entry from the last 36 hours only; with none, the strip reads <b>Log today's vitals</b>."},
      ],
      tip:"On any other screen, the same bottom bar brings you home — you can't get lost."
    },
    {
      eyebrow:'Module 2 · Set your focus',
      title:"Pin your Current Program",
      tagline:"Pinning a program puts it front-and-center on your dashboard so today's training is always one tap away.",
      scene:{glyph:'📌',caption:'Tap “See all” → choose a program → Set as Active',color:'rgba(212,175,55,0.3)',glow:'rgba(212,175,55,0.14)'},
      narration:"See that hero card at the top? Tap “See all,” and a sheet slides up with every program. Pick the one you're running, hit Set as Active Program, and it pins to your dashboard — split chips and all. Change it anytime; it remembers your choice.",
      steps:[
        {tx:"On the dashboard, tap <span class='tap'>See all</span> (top-right of <b>Current Program</b>)."},
        {tx:"In the sheet, tap a program — the checkmark confirms your pick."},
        {tx:"Tap <span class='tap'>Set as Active Program</span>. Your hero card updates instantly, the program's card in the Home rail starts to glow, and on the Programs tab it carries a <b>Current</b> label."}
      ],
      cta:{ico:'📌',label:'Try it now',name:'Open the dashboard & pin a program',href:'dashboard.html'}
    },
    {
      eyebrow:'Module 3 · Find your workout',
      title:"Browse Programs & open a workout",
      tagline:"The Programs tab is your menu of training styles"+
        ".",
      scene:{glyph:'🏋️',caption:'Programs tab → category → split → today’s workout',color:'rgba(139,92,246,0.35)',glow:'rgba(139,92,246,0.14)'},
      narration:"Tap Programs on the bottom bar. You'll see the color-coded programs — Flagship tier: Strength & Supersets, Project Muscle Confusion, Mike Cross' Favorites, Everything Under the Kitchen Sink, The Modality Matrix, the High-Volume Training Template, and Built to Last"+
        ". Tap one, pick a split, and you're on the workout page with every exercise laid out.",
      steps:[
        {tx:"Tap <span class='tap'>Programs</span> in the bottom bar. The program you're running is pinned at the top under <b>Your program</b>, with the week you're on and what's next. Tap <span class='tap'>Continue</span> to open your next day. The <b>Exercise Library</b>, <b>Build a Program</b> and <b>Collections</b> sit in the row just under it."},
        {tx:"Each card says who the program is <b>best for</b>, with its length and days a week as chips. Tap a <b>category card</b>"+
          " to see its splits."},
        {tx:"Pick a <b>split / day</b> to open that workout, ready to log."},
        {tx:"Can't decide? Most category pages have a <span class='tap'>🎲 Surprise Me</span> button near the top — tap it to jump straight into a random split or workout from that program."},
        {tx:"New to <b>Mike Cross' Favorite Splits</b>, <b>Strength & Supersets</b>, <b>Kitchen Sink</b> or <b>The Modality Matrix</b>? The program's page asks three short questions and sets your level: <b>Novice</b>, <b>Advanced</b> or <b>Expert</b>. <b>Project Muscle Confusion</b>, <b>High-Volume</b> and <b>Built to Last</b> have Advanced and Expert. Tap <span class='tap'>Change</span> there any time."},
        {tx:"Like to train a certain way? On all seven of Mike's own programs, at Advanced and Expert, the row under your level sets your <b>style</b>: <b>As written</b>, <b>Low reps</b>, <b>Pyramid</b>, <b>Tempo</b>, <b>High volume</b>, <b>High reps</b> or <b>Heavy & light</b>. (Kitchen Sink leaves out Pyramid: its lifts are pyramids already.) The lifts stay the same, and As written always brings the program back."}
      ],
      cta:{ico:'🏋️',label:'Try it now',name:'Browse all the programs',href:'dashboard.html?tab=programs'}
    },
    {
      eyebrow:'Module 3b · Your place in a program',
      title:"The day-by-day schedule",
      tagline:"Your active program shows up on Home as the day you're actually on — not as a list of every workout.",
      scene:{glyph:'📅',caption:'Home: week strip → today’s card → Start → next day, automatically',color:'rgba(225,29,72,0.35)',glow:'rgba(225,29,72,0.13)'},
      narration:"Set a program active and the Home screen becomes it. Under the week heading there's a row of seven pills — one per day of that week. A number means you haven't trained it, a check means it's banked, and a moon means it's a rest day. The card underneath is that day: what you're training, how many exercises and sets, roughly how long, and a Start button. Finish the workout and it moves you to the next day on its own. The arrows either side of the week heading page forward and back through the whole block, and tapping any pill jumps straight to that day. The program's own page is still there for everything about the program rather than about today — see the next module.",
      steps:[
        {tx:"Make <b>Strength &amp; Supersets</b> your active program, then open <b>Home</b>."},
        {tx:"Tap any <b>day pill</b> under the week heading to preview that day: what it trains, how many exercises and sets, and whether it's done. Tap <span class='tap'>Make this today</span> to move the card there, or <span class='tap'>View workout</span> to read it first."},
        {tx:"A program without a fixed week, like the splits you pick from, shows the workout <b>after the one you last finished</b> instead. Nothing finished yet, or no clear order? It says <b>Choose a workout</b>."},
        {tx:"Today's card carries the <b>block track</b>, one segment per week (done weeks gold, this week ringed, a deload dashed), with <b>Start</b> in thumb reach without scrolling. Under the card, the <b>block row</b> says where you are — <b>Week 4 of 6 · Day 22 of 42</b> — how many days you've trained this week against the same point last week, and a ring for how much of the block is done. Tap it, or the streak strip, to see the whole block: every day marked done, missed, rest or today. Tap a done day to open that workout."},
        {tx:"Use <span class='tap'>‹</span> and <span class='tap'>›</span> to page through the weeks of the block. Some programs plan a <b>deload</b> week: Strength & Supersets in week 6, The Modality Matrix in its last week. It carries a badge beside the week number and is built lighter: each exercise keeps about two-thirds of its working sets, drop sets are left out, and every set stops 2–3 reps short of failure, with the card saying so. It's the program's own plan, not something you have to remember to take."},
        {tx:"Tap <span class='tap'>Start Day N</span> and a quick <b>Readiness Brief</b> opens first — your Recovery Score ring (if you've logged one, see Module 1) alongside a front/back map showing how recovered today's actual muscle groups are. A \"Today: Chest · Back\" line names which ones, and everything else on the map dims — it's not blank, it just isn't part of today. Tap <b>Begin</b> to head into the workout, or <b>Skip</b> — it never blocks you, just a heads-up before you load the bar. When something is genuinely off — a muscle group still overreached or a low Recovery Score — a third <b>Lighter</b> button appears: one tap and every exercise in that session is built with one working set fewer, and each card says why. It only shows up when there is a reason for it, and not on a deload day, which already cuts deeper."},
        {tx:"<b>Notifications</b> are asked for once, and only after you've earned something worth being told about — a 🔔 chip on Home once you've finished a workout, or right under your new records on the Session Complete screen. Tap <b>Notify me</b> and you'll get a push the next time you beat a lift, plus a check-in on your week every Sunday. Tapping one opens what it is about: a new record opens <b>History</b> (or the workout you're in, if it's still open), the weekly check-in opens <b>Stats</b>. Say no and the app doesn't ask again — but you can turn them on or off any time with the <b>Notifications</b> switch in <b>Settings</b>, and choose which ones you get — new records, the weekly check-in, the rest timer — under <b>Which pushes</b>. Lock your phone or switch apps mid-rest and the <b>Rest timer</b> push tells you when there are 10 seconds left. Tapping it brings back the workout you were on, with your sets and the countdown, in the theme you left it in. It may land a few seconds late. Those follow your account to every phone. On iPhone, open the app from its Home Screen icon first; Safari only allows notifications for installed apps."},
        {tx:"Finish the workout and the completion screen adds a <b>muscle map reveal</b> — which regions you actually trained today, shaded by how much work each one got, with a <b>Save card</b> button to keep or share it. Then the app advances you to the next day automatically."},
        {tx:"Landed on a <b>rest day</b>? You'll get a recovery card with what's next — and a <b>Train anyway</b> button if you'd rather not wait."},
        {tx:"Life got in the way? On a program Home tracks day by day, open its page, tap <b>Program list</b>, then <span class='tap'>Reorder days</span> to reshuffle this week. A rest day passes on its own: the next calendar day, Home moves on."}
      ],
      cta:{ico:'📅',label:'Try it now',name:'Open your dashboard',href:'dashboard.html'}
    },
    {
      eyebrow:'Module 3c · The program page',
      title:"Overview and Program list",
      tagline:"Tapping a program opens its landing page: what it is on one tab, every workout in it on the other.",
      scene:{glyph:'📘',caption:'Overview · Program list — identity on one side, workouts on the other',color:'rgba(225,29,72,0.35)',glow:'rgba(225,29,72,0.13)'},
      narration:"Home is about today. A program's own page is about the program. Every program has one, and most work the same way: two tabs. (A few, like Built to Last and the High-Volume Template, show everything on one page instead.) It opens on <b>Overview</b> — what the program is, who it is for, and a link to the program's full written guide. Switch to <b>Program list</b> for every workout in that program as a tappable row. Programs the app tracks day by day show more on the list: a day number, roughly how long each session takes, a green check once you've banked it, and Reorder days for reshuffling a week. Tapping a checked row opens exactly what you lifted that day. Programs built as a library of splits show the splits first and drill in to their workouts.",
      steps:[
        {tx:"Open <b>Strength &amp; Supersets</b> from the Programs tab — it lands on <b>Overview</b>."},
        {tx:"On the program you're running, the big button reads <span class='tap'>Continue · Day N</span> and opens today's day, the same one Home opens."},
        {tx:"Under <b>Learn the program</b>, tap the program's guide for how the split works, its set styles and its rules, or <b>All program guides</b> for every program's."},
        {tx:"Tap <span class='tap'>Program list</span> for the workouts — each row shows <b>Day N</b> and its rough duration."},
        {tx:"Tap a row to train it. Tap a <b>checked</b> row instead and you get that day's log."},
        {tx:"Tap <span class='tap'>Reorder days</span> to drag this week's workouts into a different order. Other weeks are left alone, and days you've finished stay put."},
        {tx:"Now open a <b>library</b> program like Everything Under the Kitchen Sink: same two tabs, but Program list shows its <b>splits</b> first and drills into each one's workouts."}
      ],
      cta:{ico:'📘',label:'Try it now',name:'Open Strength & Supersets',href:'cat-strength.html'}
    },
    {
      eyebrow:'Module 4 · ⭐ Core skill',
      title:"Log your sets + rest timer",
      tagline:"This is the heartbeat of the app. A training day is a compact list — tap an exercise to open it, log weight and reps, check it off, rest auto-starts.",
      scene:{glyph:'✅',caption:'Tap the exercise → enter weight & reps → tap ✓ → rest timer fires',color:'rgba(52,211,153,0.35)',glow:'rgba(52,211,153,0.12)'},
      narration:"Open a training day and you get the whole session as a tidy list — one row per exercise, each showing its number, its name and a running set count. Tap the exercise you’re on and it opens in place, logger and all; everything else stays folded away, so you only ever see the one you’re actually lifting. Punch in your weight and reps, then tap the check. Two things happen: the set locks in, and your prescribed rest timer kicks off automatically. Finish an exercise and the app moves with you — that one folds back up with a green ✓ and the next one opens on its own, no tap needed. Last time's top weight shows right on the card, so you always know what to beat. Drop sets and AMRAP rows are built in too — look for the ∞ symbol.",
      steps:[
        {tx:"Tap any <b>exercise row</b> in the day to open it — the logger comes up with it. Only one exercise is open at a time; the rest stay folded to a single row showing <b>“2/5 Sets”</b> and a thin bar underneath, one segment per set, that fills green as you log them, so you can see your progress through the day at a glance. Once two or more exercises are finished they fold into a single <b>“N exercises done”</b> row above the one you're on, so your current lift stays near the top; tap that row to see them again, and open any of them to fix a set. To fold the open one back up, tap its <b>header</b> (the number and rep line at the top of the card) or <span class='tap'>Hide</span> in the Log Sets row — your logged sets stay put. On programs where tapping the exercise name renames it, that still works; tap the number or rep line instead."},
        {tx:"A <span class='tap'>ⓘ</span> in the card's header means that exercise has a <b>coaching cue</b> from the program — tap it to read the cue, tap again to tuck it away. Cards without a cue don't show the button at all, so if it's there, there's something to read."},
        {tx:"Type your <b>Weight</b> and <b>Reps</b> for the set. On a phone keyboard, <b>Next</b> jumps from weight to reps and <b>Done</b> logs the set. A typo is caught before it is logged: a weight far from your best on that lift (1350 when you meant 135) asks <b>Did you mean 135 lb?</b>, and reps must be a whole number, like 8."},
        {tx:"Tap the <span class='tap'>✓</span> checkbox — the set saves and the <b>rest timer auto-starts</b>."},
        {tx:"While you rest, the countdown shows in <b>one</b> place: a <b>rest row</b> right under the set you just logged, with <b>−15s</b> / <b>+15s</b> to buy or give back time. The strip at the top keeps your elapsed session time, and when the rest is over a full-width bar drops in at the top, wherever you've scrolled. The <span class='tap'>⏱️ Rest: 90 sec</span> chip on the card is <b>not</b> a countdown — it's the rest your program prescribes for that exercise, and it stays put so you can always see the target. Tap it to start or stop a rest yourself, handy for warm-up sets you don't log."},
        {tx:"Beat your best weight on a lift and the set says so right there: <b>🏆 New best — 190 lb, up from 185</b>, with a buzz. It counts against your earlier sessions on this phone, so the very first time you log a lift is your starting point, not a record."},
        {tx:"On a program page, tap a dotted <b>name, sets or rest</b> to change it. It is saved for you, on every phone, and the lift keeps its history under the new name. Clear the box to put the program's own text back."},
        {tx:"Ticked the wrong row? Tap the <span class='tap'>✓</span> again to untick it — that set is <b>removed from the workout</b>, so Finish never banks a set you didn't do."},
        {tx:"Interrupted mid-set? A refresh, an app update or switching week tabs never costs you anything: your ticked sets, a number you typed but haven't confirmed yet, and a <b>running rest timer</b> (still counting toward its original end) all come back where you left them. A conditioning workout you've started holds the update until you leave the page, and the update banner asks before it reloads one you'd lose."},
        {tx:"A <b>“+ DROP”</b> or <b>“+ AMRAP”</b> row appears automatically when the program calls for it."},
        {tx:"Logged every set of an exercise? The card asks <b>how it went</b> \u2014 <span class='tap'>Easy</span> (three or more reps left), <span class='tap'>Solid</span> (one or two left) or <span class='tap'>To failure</span> (nothing left). One question per exercise, not per set, and it steers the next session's suggested load \u2014 <b>To failure</b> holds the weight where it is rather than pushing it up."},
        {tx:"On the card's rep scheme, a <b>∞ symbol</b> marks a drop set or burnout round taken to failure — one ∞ per AMRAP set, so <b>“12 · 10 · 8 · ∞ ∞”</b> means two back-to-back AMRAP drops after the working sets. In the Log Sets table itself, that row's Reps box still says <b>“AMRAP”</b> — type in exactly how many reps you completed."},
        {tx:"A <b>🧩 Cluster</b> exercise breaks each working set into mini-sets — the Log Sets row shows a rep bubble per mini-set (e.g. <b>5 + 5 + 5</b>) instead of one box, prefilled with the target so you only edit the ones that came up short (like a <b>5 + 5 + 3</b> last mini-set). Tap the <b>🧩 Cluster</b> badge or note on the card itself to adjust the whole breakdown — your split saves the moment you hit Save, and the rep bubbles pick it up the next time you open the workout. It's your own personal adjustment and never changes what the program publishes."},
        {tx:"When a rest runs out, a <b>green bar</b> slides in just under the session strip — <b>Rest over</b> and what's next — so you see it even with your phone on silent and music playing. It never gets in the way of a tap, and it clears itself a few seconds later."},
        {tx:"Your <b>screen stays on</b> from your first logged set until you finish — and comes back on its own after a call, a text or switching apps. Prefer it to sleep between sets? Turn off <b>Keep screen on during workouts</b> in <b>Settings</b> — ☰ → Settings on Home, or <span class='tap'>All settings →</span> under ⚙️ Rest cues mid-session — and the screen then stays on only while a rest is counting down. The same page has <b>Start rest after logging</b>, <b>Rest countdown sounds</b>, a <b>10-second warning</b>, <b>Vibrate</b>, <b>Auto move after logging</b> (finishing an exercise opens the next one), <b>Auto move after rest</b> (off by default; on, a rest reaching 0 jumps you to your next set) and <b>Show max weight logged</b> (your heaviest weight beside Last). Nothing changes until you tap <span class='tap'>Save changes</span>; <span class='tap'>Cancel</span> leaves everything as it was. Phone on silent? When a rest ends the whole screen <b>flashes green</b> as well as showing the Rest over bar, so you see it from the bench."},
        {tx:"Under the rest countdown, tap <span class='tap'>🎬 Full screen</span> for <b>Video view</b> — a big countdown with an <b>Up Next</b> card showing what's coming. Tap <span class='tap'>☰ List view</span> to switch back; the app remembers whichever you picked last. Next to it, <span class='tap'>⚙️ Rest cues</span> opens the sound, vibrate, 10-second warning and screen-on switches without leaving your set."},
        {tx:"Tap an exercise in today's list and it opens <b>full screen</b>: every set of the lift on one screen with bigger boxes, and the bottom bar hidden so nothing else competes for your thumb. The gold <span class='tap'>Log set 2 · 140 × 10</span> button at the bottom logs the next set exactly as shown — one tap per set you don't change; tap a box first only when a number is different. Finish an exercise and the next one takes the screen. A superset or tri-set opens as its whole block, A / B / C stacked the way the list shows it, and the button walks the rounds A1, B1, A2… Use <span class='tap'>‹</span> / <span class='tap'>›</span> to move between exercises, and <span class='tap'>✕</span> (or your phone's Back) to return to the list, which stays your overview of the day: the exercise folds back to its row, edged in gold until it's finished, and one tap on that row picks up at the next set. To log straight from the list instead, tap the <span class='tap'>⌄</span> at the end of a row and the exercise opens right there; <span class='tap'>⌃ Collapse</span> at its foot folds it back. While a rest runs in full screen, <b>the rest takes the screen</b>: a big countdown, <span class='tap'>−15s</span> / <span class='tap'>+15s</span>, an <b>Up next</b> panel with the set you owe and its weight × reps, and <span class='tap'>Skip rest</span> in the thumb spot. Need to fix the set you just logged? <span class='tap'>Show sets</span> brings the exercise back for that rest; the next rest takes the screen again."}
      ],
      tip:"The card shows <b>“Last: X lb · date”</b> plus a green <b>“Suggested: X lb”</b> — the app's planned load for today, computed from how last session went: every set has to reach the <b>top</b> of its rep range to move up (on <b>4×10-12</b> that means 12s; a pyramid like 12, 10, 8, 8 is checked set by set), a session with sets missing holds the weight, and a set that came up short repeats it. When a program changes the sets and reps from week to week, it compares you only with the last time you did that same scheme; if you never have, you see your last weight and no suggestion. Machine, cable and plate-loaded lifts step up half as far as the free-weight version. The sets the suggestion was worked out from are pre-filled with that planned load, so one tap on ✓ logs exactly what it says — weight and reps boxes come pre-filled with your suggested numbers in a faint, italic <b>“ghost”</b> style — that's a suggestion, not a logged value yet. Tap the box to select it (type over it to change the number, or just leave it and tap ✓ to accept it as-is) — either way it solidifies to a normal, confirmed value the instant you touch it. On a rep <b>range</b> it's <b>double progression</b>: short of the top, the weight stays and the hint asks for <b>one more rep</b> per set than last time (e.g. <b>“Suggested: 100 lb × 11”</b>) — the reps box still shows what you actually did, so a quick ✓ never logs reps you didn't do; once every set reaches the top, the weight goes up and the reps start again from the bottom of the range. Stall on the same weight for 4 sessions straight and the app doesn't just flag it — it automatically prefills a <b>−10% deload</b> next time, so the plateau actually breaks instead of sitting there as a badge you have to act on yourself. And remember: ∞ in the rep scheme is just shorthand for AMRAP — always log your real rep count in the Log Sets box."
    },
    {
      eyebrow:'Module 5 · Customize',
      title:"Replace, Reorder & Notes — all in the ⋮ menu",
      tagline:"Every per-exercise action lives in one place: the ⋮ button in the corner of each card. Swap the movement, reorder your lineup, leave a note, set a tempo, check your progress, or add an intensifier.",
      scene:{glyph:'⋮',caption:'Replace · Reorder · Notes · Tempo — one menu, top-right of every card',color:'rgba(212,175,55,0.32)',glow:'rgba(212,175,55,0.14)'},
      narration:"Tap the ⋮ in the top-right corner of any exercise card. Everything you can do to that exercise is in there — replace the movement, reorder your lineup, leave a note, add a tempo, pull up your progress history, or turn on a drop, cluster or superset. A gold dot on the ⋮ means that exercise already has a note or a tempo saved.",
      steps:[
        {tx:"<b>🔁 Replace exercise</b> — shows your top 3 closest matches (same muscle + movement first), each tagged with its equipment and a weight to start at. Pick one and the card swaps in place, <b>for today</b>; turn on <b>Keep this swap</b> in the same sheet to keep it on this page from now on. Sets you log on the substitute are its own, and History shows them as <b>“swapped from …”</b>. Sets you already did on the original stay ticked on the card, marked <b>“Done as …”</b>, so you carry on from the next set."},
        {tx:"<b>↕️ Reorder exercises</b> — big <span class='tap'>▲ Up</span> / <span class='tap'>▼ Down</span> buttons on every card. The new order is for <b>today</b>; turn on <b>Keep this order</b> in the bar at the bottom to make it this workout's order from now on."},
        {tx:"Replace and Reorder are also <b>right on the open exercise</b>, in one row under its sets with the other two “change today” buttons: <span class='tap'>Replace</span> · <span class='tap'>Reorder</span> · <span class='tap'>+ Set</span> · <span class='tap'>Skip</span>. <b>+ Set</b> adds a set when the last one went well; <b>Skip</b> is for when the machine is taken. Both are just for today — a skip keeps any sets you already logged, drops the rest from the workout's total, and moves you on to the next exercise; <b>Undo skip</b> brings them back."},
        {tx:"On a long day (ten exercises or more), a <span class='tap'>↑ Back to top</span> button waits under the last exercise. And Back from a workout returns a program's page to the same tab and scroll spot you left."},
        {tx:"Your phone's <b>Back</b> gesture closes whatever sheet is open and takes you from a day back to its day list, the way you'd expect — and <b>Esc</b> closes a sheet on a keyboard. Coming back to Home, History or Stats puts you on the tab and the spot you left, and a half-built workout in the builder is still there when you return."},
        {tx:"<b>📝 Notes</b> — leave a per-exercise note that saves right onto it. The ⋮ shows a gold dot once a note is saved."},
        {tx:"Same menu for <b>Tempo</b>, <b>Progress</b>, and drop/cluster/superset controls. Progress is the lift's history: its trend, the <b>next suggested load</b>, your <b>best set</b>, and the <b>last five sessions</b> — tap one to open that workout. The same sheet opens from a lift's name on a finished workout and from Stats."},
      ],
      tip:"A weight tagged <b>“from your log”</b> is a real number you've lifted before; <b>“≈”</b> is a starting estimate — trust the real one, treat the estimate as set-1 only. Pick the same swap again later and it moves to the top, marked <b>“Used before.”</b> Every active substitution — and an <b>Revert</b> for each — lives under <b>Stats → My Substitutions</b>."
    },
    {
      eyebrow:'Module 6 · ⭐ Core skill',
      title:"Finish Workout, PRs & live summary",
      tagline:"As you check off sets, a live stat strip tracks your session. Finishing logs it — PRs and all.",
      scene:{glyph:'🏆',caption:'Live timer + sets done → set counter → Finish → PRs logged',color:'rgba(212,175,55,0.32)',glow:'rgba(212,175,55,0.14)'},
      narration:"The moment you check your first set, a timer and a sets-done counter come alive at the top. Tap the set counter (it reads like 1/46) anytime to see your session take shape. When you're done, hit Finish Workout — the app saves the session, counts your sets, and flags any personal records you just set. That's how PRs get earned.",
      steps:[
        {tx:"Check off sets — the <b>sticky stat strip</b> tracks duration + total sets live. The small gold ring beside the count fills as you go, the same ring Home uses for your week."},
        {tx:"Tap the <span class='tap'>set counter</span> (it reads like <b>1/46</b>) to open your in-progress session summary."},
        {tx:"Tap <span class='tap'>End workout</span>, then <b>Log workout</b> on the confirm dialog — <b>PRs are detected and saved automatically</b>. Changed your mind, or opened it by accident? <b>Exit &amp; discard</b> asks you to confirm exactly how many sets you're about to lose, then backs out with nothing saved to your history. Discarded by mistake? The dashboard offers a one-tap <b>Restore discarded workout</b> banner right after — it goes away once you log a new workout, so use it right away."},
        {tx:"<b>Session Complete</b> leads with a ring of the <b>sets you logged against the sets planned</b>, the day you trained (\"Chest done\"), how long it took and the pounds you moved. A new record gets its own gold <b>PR</b> medal with the lift and the weight, and a program session shows its block track, the current week marked. It also adds a gold <b>Strain ring</b> with your estimated <b>calories burned</b> in the middle — a real estimate from the weight you actually moved, your logged bodyweight, and session length, not a flat guess. The ring reads your <b>strain for the day (0–21)</b> against your own recent training, not anyone else's — it needs a few sessions of history before it can compare, so it starts quiet on a brand-new account and fills in as you log more."},
        {tx:"Further down, a gold <b>Refuel</b> card recommends a single-feeding <b>protein target</b> (plus the session's calories) sized to what you just did — harder sessions bump the number up. Tap <span class='tap'>Find a recipe →</span> to jump straight into Mike's Cookbook with a search already sized to hit it. <span class='tap'>Done</span> takes you Home."}
      ],
      tip:"Beat a previous best and it's tagged with a gold <b>🏆 PR</b> in your logs — no manual tracking."
    },
    {
      eyebrow:'Module 7 · Your history',
      title:"Workout Logs & progress",
      tagline:"Every session lands here: your Active program first, with where you are in the block, then everything else under Standalone. Each lift is set against the same program day last time, so you can see what moved, and its records are named.",
      scene:{glyph:'📊',caption:'Workouts · Sets Logged · Weight PRs — your full training record',color:'rgba(212,175,55,0.3)',glow:'rgba(212,175,55,0.12)'},
      narration:"Open History from the bottom bar. Up top: three running totals — workouts, sets logged, and weight PRs, one per lift per workout. Your Active program comes next, with the week and day you're on, how many training days are done, and this week's lift days and sets against the plan, then its sessions, grouped by week. Everything else is under Standalone. Each card is named for the split you lifted, and each lift on it shows an arrow against the same program day last time: up, the same, or down, with the figure. Records are named: a weight PR, a rep PR or a volume PR. Older weeks fold to one line. Tap a card to open that exact workout, set by set. This is your proof of work and your roadmap for next time.",
      steps:[
        {tx:"Tap <span class='tap'>History</span> in the bottom bar."},
        {tx:"Read your <b>three-stat bar</b>: Workouts · Sets Logged · Weight PRs. Tap any of the three to see exactly how it is counted — the same on Stats."},
        {tx:"At the top is your <b>Active program</b>: how far through the block you are (week, day and training days done) and what's <b>up next</b>. Under that, <b>This week</b> counts the lift days and sets you've done against the program's listed ones, with your top muscles; tap it for sets per muscle and each day's planned vs done. Then every session you've logged for it. Everything else — other programs, custom workouts, one-offs — is under <b>Standalone</b>. Both are grouped by week, and live sessions appear even before you tap Finish."},
        {tx:"Each card is named for the <b>split you lifted</b> — <b>Chest</b>, <b>Legs</b>, <b>Push Day</b> — with the program in small text under it, then the date and one line per exercise with your <b>best set</b>. Train more than one program? Tap a <span class='tap'>filter chip</span> above Standalone to show just one."},
        {tx:"Each lift has an arrow — <b>↑</b> up, <b>→</b> the same, <b>↓</b> down — against the <b>same program day</b> last time (Week 3 Chest against Week 2 Chest), with the figure under it: <b>+5 lb on top set</b>, <b>+2 reps at 35 lb</b>. A lift that wasn't on that day is set against the last time you did it, and says the date. The card's <b>vs</b> chip names the workout it was compared with."},
        {tx:"Records are named: <b>Weight PR</b> (heaviest ever), <b>Rep PR</b> (more reps than ever at that weight or heavier) and <b>Volume PR</b> (most weight × reps for that lift in one workout). A lift needs an earlier workout to beat, so its first one is never a PR."},
        {tx:"Tap an <span class='tap'>exercise</span> on a card to open <b>that lift's own page</b>: your heaviest set, most reps and best volume, a <b>strength trend</b> (your estimated 1-rep max per workout over 4 weeks, 3 months, a year or all time), your <b>best weight at 1, 3, 5, 8, 10 and 12 reps</b>, every PR with its date, every workout it was in, and the lifts of the same movement you've logged. The progress sheet from a finished workout or Stats links to it too: <b>All of this lift's history</b>."},
        {tx:"Each week's heading adds it up — workouts, sets, and the change in volume from the week before. This week and last week stay open; <b>older weeks fold</b> to one line, so tap one to open it. A scheduled <b>Deload</b> week is marked, so its lighter numbers read as planned."},
        {tx:"Looking for something? Type in <span class='tap'>⌕ Search lifts or workouts</span>: lifts come first, each opening its own page, then every workout with that split, program or exercise in it. The <span class='tap'>📅</span> beside it jumps to a date: it opens that week and outlines the workout you did on or before that day."},
        {tx:"When you finish a block or a phase, a <b>Block complete</b> row appears in the Active program header. Tap it for the summary: lift days done, sets, PRs, the change in volume and each lift's estimated max from the start of the block to the end. <span class='tap'>Share this block</span> makes an image of it; <span class='tap'>See every workout in it</span> lists them."},
        {tx:"Tap a <span class='tap'>completed card</span> and it opens that exact workout, exercise by exercise, set by set — not a generic recap. Sessions still in progress open a <b>Resume</b> sheet instead."},
        {tx:"Tap <span class='tap'>⋯</span> on a card for <b>Share as image</b> (a picture of the workout, its lifts and PRs, to send wherever you like). Made a mistake, or just want to clear out a stray session? Choose <b>Delete</b> there (or long-press the card). It goes at once, with an <span class='tap'>Undo</span> bar for a few seconds in case you tapped the wrong one. If it was a day of your program, that day is <b>owed again</b>. The day stops counting toward your streak, unless you trained something else that day. If you're signed in, it's deleted on <b>every</b> device, and it won't come back on the next sync. Starting over? <b>Clear workout history</b> is in <span class='tap'>Settings</span> → Account &amp; data."},
        {tx:"To see how a lift is going, tap <span class='tap'>⋯</span> on its card, then <b>Progress</b>: its trend, your best set and your last five sessions, without digging through old logs."},
        {tx:"Want to test where you actually stand? The dashboard's Training Tools grid also has <span class='tap'>🥇 Max-Out Calculator</span> — run a heavy set and it Epley-estimates your real 1-rep max, no need to load up to an actual failure attempt."},
        {tx:"And <span class='tap'>🎁 MC Wrapped</span>, right next to it — your training summed up on one card, ready to save and send."}
      ],
      cta:{ico:'📊',label:'Try it now',name:'Open your Workout Logs',href:'workout-logs.html'}
    },
    {
      eyebrow:'Module 8 · ⭐ Make it yours',
      title:"Build Your Own workout",
      tagline:"Want a custom session? Search the library, pick exercises, set your reps, save — and run it like any program.",
      scene:{glyph:'🔧',caption:'Search → add exercises → Review (N) → Save → Start',color:'rgba(212,175,55,0.3)',glow:'rgba(212,175,55,0.14)'},
      narration:"Tap Build Your Own. It opens straight on the exercise search: type, or filter by muscle, and tap exercises to add them — they check off right in the list. When you're ready, tap the “Review (N)” pill at the bottom. Set sets, reps and tempo for each pick (and a drop, superset or cluster if you want one). The name is already filled in from the muscles you chose — keep it or type your own — then hit Save workout and tap Start workout right there. Your saved workouts sit in the My custom workouts row at the top, and Start logs sets exactly like every built-in program.",
      steps:[
        {tx:"Dashboard → <span class='tap'>🔧 Build Your Own</span> tile."},
        {tx:"<b>Search or filter by muscle</b> and tap exercises to add — added ones get a ✓."},
        {tx:"Tap the <span class='tap'>Review (N) →</span> pill: set <b>sets, reps & intensifiers</b> per exercise. The <b>name is filled in</b> from your main muscles — change it if you like, pick a program or collection if you want, then tap <span class='tap'>Save workout</span>."},
        {tx:"Tap <span class='tap'>▶ Start workout</span> in the same sheet — full set logging & PRs, just like the rest. Saved ones live under <b>My custom workouts</b> at the top of the page."}
      ],
      cta:{ico:'🔧',label:'Try it now',name:'Build a custom workout',href:'build-workout.html'}
    },
    {
      eyebrow:'Module 9 · ⭐ Make it yours',
      title:"Quick Pump — 30 or 45 minutes, no planning",
      tagline:"Short on time? Quick Pump builds a fresh, station-anchored session sized to exactly how many minutes you've got — or trims the workout you're already on.",
      scene:{glyph:'⚡',caption:'Pick 30/45 min → Generate → Start Workout',color:'rgba(249,115,22,0.32)',glow:'rgba(220,38,38,0.12)'},
      narration:"Tap Quick Pump from the dashboard. Choose 30 or 45 minutes, optionally a focus like Push, Pull, Legs, or Core, then hit Generate — it pulls a fresh mix of exercises from every program's library, paired into station-anchored supersets so you're never walking across the gym. Don't like the mix? Regenerate. Happy with it? Start Workout logs sets and PRs exactly like any other session. Already mid-workout and running short on time? Look for the ⏱ Short on time? button — it cuts sets from the workout you're already on until it fits, and keeps its reps, clusters, drop sets and whole supersets.",
      steps:[
        {tx:"Dashboard → <span class='tap'>⚡ Quick Pump</span> tile."},
        {tx:"Pick <b>30 or 45 minutes</b>, and an optional <b>focus</b> (Full Body, Push, Pull, Legs, Core)."},
        {tx:"Tap <span class='tap'>🎲 Generate Workout</span> — review the preview, tap <span class='tap'>🔄 Regenerate</span> for a different mix, or <span class='tap'>▶ Start Workout</span> to go."},
        {tx:"Already on a workout page and short on time? Tap <span class='tap'>⏱ Short on time?</span> above the first lift, pick 30 or 45 minutes, and it cuts sets from that same workout until it fits."}
      ],
      tip:"If a session that short still won't fit, Quick Pump will suggest a fast Conditioning Corner routine instead — sometimes a quick circuit beats rushing through a lift. It's also history-aware now: it leans away from any muscle you trained in the last 48 hours, a Full Body pump opens on a leg lift and then fills in whichever muscles got the least volume this week, and if you've logged a weight for an exercise before, it's prefilled and ready to confirm — no starting from zero.",
      cta:{ico:'⚡',label:'Try it now',name:'Generate a Quick Pump session',href:'quick-pump.html'}
    },
    {
      eyebrow:'Module 10 · Reference tools',
      title:"Library, Guide & Conditioning",
      tagline:"Three more tools round out your toolkit — browse exercises, read the rules, and finish with conditioning.",
      scene:{glyph:'📚',caption:'Exercise Library · Program Guide · Conditioning tab',color:'rgba(212,175,55,0.3)',glow:'rgba(212,175,55,0.12)'},
      narration:"Quick hits. The Exercise Library lets you search every movement, grouped by muscle, with tap-to-expand variations. The Program Guide explains the rules, set styles, and rep ranges behind every program. And the Conditioning tab — bottom bar, the pulse line — is where cardio, conditioning, and core finishers live.",
      steps:[
        {tx:"<span class='tap'>📚 Exercise Library</span> — search & filter every exercise by muscle group."},
        {tx:"<span class='tap'>📋 Program Guide</span> — methodology, set styles & rep ranges per program."},
        {tx:"<span class='tap'>Conditioning</span> tab — cardio & core to finish a lift or run standalone. Each card says whether it is <b>Conditioning</b> (fits your program's conditioning day) or a <b>Challenge</b> (now and then). Finish a workout and it saves itself: its card shows when you <b>last did it</b> and, where a best makes sense, your <b>🏆 Best</b>. Under <b>Fight Camp</b>, the <b>12-Week Boxing Camp</b> runs 4–5 days a week in three phases, and each week has its own focus. Its heavy-bag combos are short number chips (1 = Jab, 2 = Cross…) with the new ones marked, and the round you're on shows its combos right under the timer. If the page reloads mid-session it picks up where you were, round clock included, and a finished session is logged for you."}
      ],
      cta:{ico:'📚',label:'Try it now',name:'Open the Exercise Library',href:'exercise-library.html'}
    },
    {
      eyebrow:'Module 11 · Fuel the work',
      title:"Track macros in the Nutrition tab",
      tagline:"Lifting is half the job — the 🍎 Nutrition tab tracks calories, protein, fat and carbs against your goals, day by day.",
      scene:{glyph:'🍎',caption:'Daily kcal · P/F/C rings · day calendar · food search + barcode',color:'rgba(239,68,68,0.32)',glow:'rgba(239,68,68,0.12)'},
      narration:"Tap Nutrition on the bottom bar. Up top, a week calendar — tap any day to log against it. Below, your daily totals as rings filling toward your goals for calories, protein, fat and carbs. Set those goals once with the gear, then search a huge food database — or tap the barcode icon and scan a label to pull a food in instantly.",
      steps:[
        {tx:"Tap <span class='tap'>Nutrition</span> in the bottom bar."},
        {tx:"Tap the <span class='tap'>⚙ gear</span> to set or auto-calculate your <b>calorie & macro goals</b>."},
        {tx:"Tap a day in the <b>week calendar</b> — the rings show how close you are to each goal."},
        {tx:"Tap <span class='tap'>Search food database</span>, or hit the <span class='tap'>▦ barcode</span> icon to scan a label."},
        {tx:"Your <b>day's log</b> sits right under search and your recent foods. Empty hours fold into one line; tap a line to open those hours, or tap the <span class='tap'>+</span> on the current hour to log now."},
        {tx:"Signed in with your week planned in Mike's Cookbook? Below your log, a <b>“Today's Planned Meals”</b> card shows what's already on the menu — tap <span class='tap'>Log</span> on any meal to add it in one tap, no searching."}
      ],
      tip:"The barcode scanner reads a label and auto-fills the food's full nutrition — no typing. No match? Manual entry has a one-tap link to add the product to Open Food Facts so it's found next time. And when the day still has calories left, a <b>“Cook to hit your remaining macros”</b> card links straight into Mike's Cookbook with exactly what's left — it answers with recipes that fit, and on a heavy leg day it leans the suggestions carb-forward to help you replenish. Train on a given day and you'll see a <b>“+200 kcal today — you trained”</b> line on top of your usual target — no need to separately track training vs. rest days yourself. And in the goals calculator, the Activity suggestion is now based on your real logged sessions and tonnage this week, not just a guess. Once a week, if your logged intake and bodyweight trend say your calorie target's out of sync with your goal, an <b>“Adjust your calorie target?”</b> card offers a ±100 kcal tweak — Apply it in one tap, or Not now to skip it. The two apps share one sign-in, so a meal you plan in Mike's Cookbook shows up right here — the planned card also totals your planned calories & protein against today's goal, so you can see how the day's shaping up before you've eaten a bite.",
      cta:{ico:'🍎',label:'Try it now',name:'Open the Nutrition tracker',href:'dashboard.html?tab=nutrition'}
    },
    {
      eyebrow:'Module 12 · Dial in the details',
      title:"Nutrition facts, your serving size",
      tagline:"Every food opens a tappable nutrition-facts sheet — flip between grams and oz, key in your exact amount, and the macros recalc live.",
      scene:{glyph:'🔢',caption:'Tap a food → UOM toggle (g / oz) → keypad qty → Log Food',color:'rgba(52,211,153,0.32)',glow:'rgba(52,211,153,0.12)'},
      narration:"Tap any food and its nutrition-facts sheet slides up: calories, the macro breakdown, and the micronutrients beneath. Toggle the unit between grams and ounces, or stick with the standard serving. Then use the keypad to enter exactly how much you ate — type 3 for three servings, or punch in the grams — and everything updates as you go. When it's right, tap Log Food.",
      steps:[
        {tx:"Tap any food (from search, a scan, or your day) to open its <b>nutrition-facts sheet</b>."},
        {tx:"Toggle <span class='tap'>grams</span> / <span class='tap'>oz</span> / serving — the macros recalculate instantly."},
        {tx:"Use the <b>keypad</b> to enter a custom quantity or a multiple (e.g. <b>3 ×</b> a 2-tbsp serving)."},
        {tx:"Tap <span class='tap'>Log Food</span> to drop it into your day's timeline."}
      ],
      tip:"Calories, protein, fat and carbs all update <b>live</b> as you change the unit or quantity — what you see is what gets logged."
    },
    {
      eyebrow:'Module 13 · Your go-to foods',
      title:"Favorites — log your staples fast",
      tagline:"The foods you eat every day shouldn't need a search every time. Star them once and quick-log from your Favorites library.",
      scene:{glyph:'⭐',caption:'☆ on any food → Favorites library → tap → Log Food',color:'rgba(212,175,55,0.32)',glow:'rgba(212,175,55,0.14)'},
      narration:"See that star on the nutrition-facts sheet? Tap it to save the food to your Favorites. Then, from the star in the Nutrition header, open your Favorites library — the foods you eat most, ready to go. Tap one, confirm the amount, and Log Food. Your daily staples go in with two taps instead of a fresh search every time.",
      steps:[
        {tx:"On any nutrition-facts sheet, tap the <span class='tap'>☆ star</span> to favorite the food."},
        {tx:"Open <span class='tap'>★ Favorites</span> from the Nutrition tab header."},
        {tx:"Tap a favorite and hit <span class='tap'>Log Food</span> to add it to today instantly."}
      ],
      cta:{ico:'⭐',label:'Try it now',name:'Open your food Favorites',href:'dashboard.html?tab=nutrition'}
    },
    {
      eyebrow:'Module 14 · Take it anywhere',
      title:"Install & train offline",
      tagline:"MC Training is a PWA — add it to your home screen and it works in the gym with zero signal.",
      scene:{glyph:'📲',caption:'Add to Home Screen → launches full-screen → works offline',color:'rgba(212,175,55,0.3)',glow:'rgba(212,175,55,0.14)'},
      narration:"Last thing. This app installs. Tap your avatar and look for the Install section in the account sheet — on Android that's a one-tap Install app button, on iOS it walks you through Share → Add to Home Screen. Either way it launches full-screen like a native app, and it works offline. The moment you set a program active, its pages start saving in the background — you don't have to open every day by hand first. Dead gym signal? Your programs, logging, and PRs keep working. An update banner taps you to refresh when there's something new.",
      steps:[
        {tx:"Tap your <b>avatar</b>, open the <span class='tap'>Install</span> section (or <b>Settings → Account &amp; data → Install app</b>), and follow the prompt for your device."},
        {tx:"Launch from the icon — it opens <b>full-screen, no browser bar</b>."},
        {tx:"Set a program active and its pages start saving for offline automatically — look for <b>Available offline ✓</b> under today's card on Home. It only shows when the pages really are saved, and an app update keeps them: your program still opens offline the morning after one lands. History, Stats, the Exercise Library and the builders open offline too."},
        {tx:"Gym Wi-Fi that's connected but not getting out shows the red <b>📵 Offline</b> bar, the same as no signal at all. Sets you tick meanwhile are kept on the phone and sent to your account when the connection comes back."},
        {tx:"Train <b>offline</b>; tap the green <b>🔄 Update available</b> banner whenever it appears."},
        {tx:"Turn on notifications and, once a week, you'll get a short <b>check-in push</b> — workouts logged, bodyweight trend, nutrition adherence — even on days you don't open the app."},
        {tx:"Got an invite but no password? Tap your <b>avatar</b>, enter your email and tap <span class='tap'>Email me a code instead</span>. Type the code from the email into the app — leave the app open while you check your email. On iPhone, type the code instead of tapping the email's link: the link signs in Safari, not the installed app."},
        {tx:"Sharing a phone? <span class='tap'>Sign out</span> asks whether to also <b>remove your workouts from this phone</b>; they stay in your account and come back when you sign in again. If a different account signs in on a phone that still holds someone else's training, the app asks before syncing: remove it from the phone, or add it to the new account."},
        {tx:"Not signed in? Your training lives on this device alone, so Home shows a <b>Back up your training</b> card once you've finished a few workouts and haven't saved a backup in two weeks. <span class='tap'>Back up now</span> saves the file; <span class='tap'>Later</span> hides it for a week. The account sheet, and <b>Backup &amp; restore</b> in <b>Settings → Account &amp; data</b>, say when you last backed up, and whether this browser has agreed to keep the app's data when the phone is low on space."},
        {tx:"The <span class='tap'>☰</span> menu beside your greeting on Home — and at the top of Programs, Conditioning, Nutrition, History and Stats — slides in from the left. It says whether your training is synced, then lists <b>Home</b>; <b>Train</b>: Quick Pump, Max-Out Calculator and Bonus workouts; <b>Track</b>: Stats and MC Wrapped; and <b>System</b>: Settings, Account, Quick Tour, Program guide and Report a problem. Your five bottom tabs stay as they are, and workout pages keep the screen to your session."},
        {tx:"<span class='tap'>Settings</span> is under <b>System</b> in the ☰ menu. The chips across the top jump to <b>Workout</b>, <b>Notifications</b>, <b>Look</b>, <b>Account &amp; data</b> and <b>Help</b>, and every switch is tagged <b>This phone</b> or <b>Account</b> so you know whether your other phone follows it. Changes wait for <span class='tap'>Save changes</span>, except the Notifications switch, tagged <b>Saves now</b>, because your phone asks permission the moment you tap it."},
        {tx:"Something broke, was hard to use, or could be better? <span class='tap'>Report a problem</span> — under <b>Help</b> in <b>Settings</b> — takes what kind, how much it got in the way, and your own words. The page, app version and phone type ride along, never your workouts. It works offline: the report waits on your phone and sends once you're signed in and online, and every report is read. <b>Your reports</b> under Diagnostics shows what happened to each one, and when one is fixed, Home tells you once."},
        {tx:"After an update, Home says <b>Updated</b> with the date, once. Tap it to see what changed. <b>App version</b>, under <b>Help</b> in <b>Settings</b>, always shows which version you have and whether it is the latest."},
        {tx:"Make it yours under <b>Look</b> in <b>Settings</b> — it shows the look you're wearing until you tap <span class='tap'>Change look</span>: <b>Night</b>, <b>Day</b> or <b>Match phone</b>, a look for each (Onyx, Warm graphite or High contrast at night; Sand or High contrast by day — program colours never change, and you see a look the moment you tap it), tighter or roomier spacing, <b>larger text</b>, an accent colour, and <b>Reduce motion</b> to turn off animations. They're saved on this phone and apply from the next screen you open."},
        {tx:"Not sure what happened? <span class='tap'>Diagnostics</span>, under <b>Help</b> in <b>Settings</b>, lists the errors this device has logged — what broke, where, when and the stack trace — with <span class='tap'>Copy report</span> to send it on. <b>Send error reports</b> (off by default, signed-in only) sends that list automatically. <span class='tap'>Repair this device</span> clears the app's offline copy and screen memory and downloads it fresh — your workouts, logs, settings and sign-in are left alone."},
        {tx:"Forgot to tap Finish? Twelve hours after your last ticked set, Home banks that workout for you so it counts in History, Stats and your records, and a note says so with <span class='tap'>Undo</span>. Every one is listed under <b>Done for you</b> in <b>Settings → Help</b>, each with its own Undo. Undo twice in 30 days and Home asks before banking instead, until you turn it back on there. It never changes your program, a weight or a day."},
        {tx:"Want your sets in a spreadsheet? <span class='tap'>Export sets as CSV</span> in the account sheet gives one row per set — date, workout, exercise, weight, reps, effort, PR — through your phone's share sheet."}
      ],
      tip:"Your logs, PRs, and custom workouts are saved <b>on your device</b> — private and instant. Nothing is ever trimmed: past 200 finished workouts, the older ones move to an archive that History, Stats and the exercise charts still read, and that syncs to your account in full."
    },
    {
      eyebrow:'You’re ready',
      title:"That’s the whole app 💪",
      tagline:"You can now find a workout, log every set, earn PRs, review your history, build your own, and track your macros. Time to train.",
      scene:{glyph:'🔥',caption:'Pin · Log · Finish · Review · Build · Fuel — you’ve got it all',color:'rgba(212,175,55,0.35)',glow:'rgba(212,175,55,0.16)'},
      narration:"That's it — you're tour-complete. Pin a program, log your sets, finish strong, and watch those PRs stack up — then fuel it all in the Nutrition tab. Replay this tour anytime from the dashboard. Now go put in the work.",
      finish:[
        "Pin your Current Program from the dashboard",
        "Log sets with weight, reps & auto rest timer",
        "Finish Workout to bank your PRs",
        "Review everything in History",
        "Build & run your own custom workouts",
        "Track macros, scan barcodes & log favorite foods"
      ],
      cta:{ico:'⚡',label:'Start training',name:'Go to my Dashboard',href:'dashboard.html'},
      last:true
    }
  ];

  function sceneHTML(s){
    return '<div class="scene" style="--scene-c:'+s.scene.color+';--scene-glow:'+s.scene.glow+'">'
      +'<div class="scene-glow"></div>'
      +'<div class="scene-glyph">'+s.scene.glyph+'</div>'
      +'<div class="scene-caption">'+s.scene.caption+'</div>'
      +'<div class="scene-clip"><span class="dot"></span>Tour clip</div>'
      +'<div class="scene-play">▶</div>'
      +'</div>';
  }

  /* The markup for one slide's contents. The element that wraps it belongs to
     the page: the step tour wraps it in a .slide, the one-page version in a
     plain <section>. Everything inside is identical by construction, which is
     the point of it living here. */
  function slideBodyHTML(s){
    var h='';
    h+='<div class="eyebrow">'+s.eyebrow+'</div>';
    h+='<h1 class="slide-title">'+s.title+'</h1>';
    h+='<p class="slide-tagline">'+s.tagline+'</p>';
    h+=sceneHTML(s);
    h+='<div class="narration"><p>'+s.narration+'</p></div>';
    if(s.steps&&s.steps.length){
      h+='<div class="steps-label">Step by step</div><ol class="steps">';
      s.steps.forEach(function(st,n){
        h+='<li class="step"><div class="step-n">'+(n+1)+'</div><div class="step-tx">'+st.tx+'</div></li>';
      });
      h+='</ol>';
    }
    if(s.finish&&s.finish.length){
      h+='<div class="steps-label">You can now</div><ul class="finish-list">';
      s.finish.forEach(function(f){ h+='<li><span class="chk">✓</span><span>'+f+'</span></li>'; });
      h+='</ul>';
    }
    if(s.tip){
      h+='<div class="tip"><div class="tip-ico">💡</div><div class="tip-tx"><b>Pro tip:</b> '+s.tip+'</div></div>';
    }
    if(s.cta){
      var cls=s.last?'finish-cta':'try-cta';
      if(s.last){
        h+='<a class="finish-cta" href="'+s.cta.href+'" onclick="MC_TOUR.markDone()">'+s.cta.ico+' '+s.cta.name+' →</a>';
      } else {
        h+='<a class="try-cta" href="'+s.cta.href+'">'
          +'<div class="try-cta-ico">'+s.cta.ico+'</div>'
          +'<div class="try-cta-body"><div class="try-cta-lbl">'+s.cta.label+'</div><div class="try-cta-nm">'+s.cta.name+'</div></div>'
          +'<div class="try-cta-arrow">→</div></a>';
      }
    }
    return h;
  }

  /* Marks the tour seen. It lives here, beside the renderer that emits the
     finish button, because quick-tour-full.html renders the same slides and
     never had quick-tour.html's own markDone(), so its finish button threw
     (fleet audit B-TAP-502). */
  function markDone(){ try{ localStorage.setItem('mc_tour_done_v1','1'); }catch(e){} try{ sessionStorage.removeItem('mc_tour_step_v1'); }catch(e){} }
  window.MC_TOUR = { SLIDES: SLIDES, slideBodyHTML: slideBodyHTML, markDone: markDone };
})();
