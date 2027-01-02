/* ==========================================================================
   conditioning-data.js  —  Phase 1
   --------------------------------------------------------------------------
   Data for the standalone "Conditioning" tab (cardio · conditioning · core).
   Kept in its own file so it is cleanly decoupled and portable for the Phase 3
   repository split (Workout-Rolodex). Add future sub-categories by appending to
   CONDITIONING.subcategories — no other code changes required.

   Sub-category shapes:
     { type:'routines',  ... routines:[{id,name,tag,meta,href,stats[],kind,legs?,best?,unit?,protocol?}] }
     { type:'exercises', ... exercises:[{name,muscle}] }   // reference list
   cat-faint.html carries the same `meta` text. `tag` is the routine's KIND
   (Challenge, Conditioning, Camp) and then its type, because the stat chips already carry time and rounds (app-areas-roadmap.md A5).

   protocol (Phase 4 guided interval timer — mc-interval.js):
     { rounds:N, scoring:'time', steps:[{label, secs, rest?}] }
     secs:0 = untimed station (stopwatch counts up, lifter taps Next).
     Only a routine with NO page of its own carries one. The ten workout pages
     run their own timers; a second copy of a workout here drifted into a
     different workout (conditioning-revision-roadmap.md, C3).

   kind   'conditioning' fits a program's conditioning day and may be
          suggested; 'challenge' and 'camp' are picked by the athlete.
   legs   true = lunge-heavy, never suggested the day after legs.
   best   what a best result is: 'time' (fastest), 'reps' (most, kept per
          level) or, unset, no best: a fixed-length workout only shows when it
          was last done. An object sets it per level: { Reps: 'time' }.
   ========================================================================== */
const CONDITIONING = {
  subcategories: [
    {
      id: 'faint',
      type: 'routines',
      name: 'Not for the Faint of Heart',
      icon: '🔥',
      color: '#E24B4A',
      blurb: 'High-intensity circuits and challenge workouts.',
      routines: [
        { id: 'the-500', name: 'The 500', tag: 'Challenge', href: 'the-500.html',
          kind: 'challenge', legs: true, best: 'time',
          meta: '15 minutes of jump rope and 300 walking lunges in three sets, then the 1–18 pushup ladder and a 29-rep finisher: 200 pushups. A test of grit.',
          stats: ['🔥 ~45 min', '💀 Full body'] },
        { id: 'driveway-demolition', name: 'Driveway Demolition', tag: 'Challenge · 6 days', href: 'driveway-demolition.html',
          kind: 'challenge', best: 'reps', unit: 'pushups',
          meta: 'A 6-day challenge: the 1–18 pushup ladder every day, with a core circuit that changes every two days. Aim for 150, then 171, then 200.',
          stats: ['📅 6 days', '💪 Pushups + Core'] },
        { id: 'hell-week', name: 'Hell Week', tag: 'Challenge · 4 levels', href: 'hell-week.html',
          kind: 'challenge', legs: true, best: 'reps',
          meta: '7 exercises a round, 3 to 5 rounds: rope, pull-ups, pushups, squat jumps, heels to heaven, mountain climbers with kettlebell thrusts, and walking lunges. One level a week for 4 weeks.',
          stats: ['🔥 3–5 rounds', '💀 4 levels'] },
        { id: 'turn-and-burn', name: '30 Minute Turn & Burn', tag: 'Conditioning · Circuit', href: 'turn-and-burn.html',
          kind: 'conditioning', best: 'reps',
          meta: '15 minutes of jump rope and 10 rounds of max-effort burpees. Do all the rope first, or save 5 minutes for the end. Optional lunge burnout.',
          stats: ['⏱️ 30 min', '🔥 10 rounds'] },
        { id: 'full-body-pyramid', name: 'Full Body Pyramid', tag: 'Challenge · Pyramid', href: 'full-body-pyramid.html',
          kind: 'challenge', legs: true, best: { Reps: 'time' },
          meta: 'Five moves down the pyramid, then back up. Timed: 3 rounds, 5 minutes down to 1. Reps: 4 rounds, 100 down to 25. 75 walking lunges every round.',
          stats: ['🔺 2 formats', '💀 Full body'] },
        { id: '45-minute-burner', name: '45 Minute Burner', tag: 'Conditioning · Cardio', href: '45-minute-burner.html',
          kind: 'conditioning', best: { Burpees: 'reps' },
          meta: '15 minutes of incline treadmill and 15 of jump rope around one main event: 10 rounds of burpees or the 1–18 pushup ladder.',
          stats: ['⏱️ ~45 min', '💀 Pick your core block'] },
        { id: 'popeye', name: 'Popeye', tag: 'Conditioning · Grip', href: 'popeye.html',
          kind: 'conditioning',
          meta: 'A short forearm and grip workout: 9 rice bucket moves at 30 seconds on, 30 off, then wrist rolls forward and backward.',
          stats: ['💪 Forearms', '⏱️ ~12 min'] },
        { id: 'boxing-routine', name: 'Boxing Routine', tag: 'Conditioning · Boxing', href: 'boxing-routine.html',
          kind: 'conditioning', best: 'reps',
          meta: '3 rounds of jump rope, 3 on the heavy bag, five 3-minute conditioning rounds, sit-ups to failure and a run.',
          stats: ['🥊 3 phases', '⏱️ ~50 min'] },
        { id: 'battle-ropes', name: 'Battle Ropes', tag: 'Conditioning · Gauntlet', href: 'battle-ropes.html',
          kind: 'conditioning',
          meta: '8 rope moves, twice through, across 5 levels. Push-ups every minute after the ropes, or push-ups and burpees between rope sets, then a jump rope finisher.',
          stats: ['🪢 5 levels', '⏱️ ~30–40 min'] }
      ]
    },
    {
      id: 'fight-camp',
      type: 'routines',
      name: 'Fight Camp',
      icon: '🥊',
      color: '#f43f5e',
      blurb: 'Multi-week camps that build round by round.',
      routines: [
        { id: 'boxing-camp', name: '12-Week Boxing Camp', tag: 'Camp · 4–5 days a week', href: 'boxing-camp.html',
          kind: 'camp',
          meta: 'Rope and heavy-bag rounds grow 3 → 4 → 5 across the camp. The bag combos build round by round, each week has its own focus, and the finishers get longer each phase.',
          stats: ['⏱️ 3:00 / 0:30 rounds', '🥊 Combo progression'] }
      ]
    },
    {
      id: 'intervals',
      type: 'routines',
      name: 'Sprint Intervals',
      icon: '⚡',
      color: '#e11d48',
      blurb: 'Short all-out intervals on a guided timer.',
      routines: [
        // The card opens the timer itself: this routine has no page of its
        // own. A program can run it at its own length with ?rounds=N.
        { id: 'sprint-30-10', name: '30/10 Sprint Intervals', tag: 'Conditioning · Intervals', href: 'conditioning-timer.html?id=sprint-30-10',
          kind: 'conditioning',
          meta: 'All-out 30-second sprints with 10 seconds of rest. Pick a machine or surface you can sprint on with perfect form: air bike, rower, ski erg, treadmill or hill, sled.',
          stats: ['⏱️ ~5 min', '💀 Max effort'],
          protocol: { rounds: 8, scoring: 'time', steps: [
            { label: 'Sprint — all out', secs: 30 },
            { label: 'Rest', secs: 10, rest: true }
          ] } }
      ]
    },
    {
      id: 'cardio-core',
      type: 'exercises',
      name: 'Cardio & Core',
      icon: '🏃',
      color: '#f59e0b',
      blurb: 'Standalone cardio and core movements — drop them in after a lift or run them on their own.',
      exercises: [
        // Cardio
        { name: 'Battle Ropes Phase 1 — Basic', muscle: 'Cardio' },
        { name: 'Battle Ropes — Intermediate', muscle: 'Cardio' },
        { name: 'Battle Ropes — Advanced Level 1', muscle: 'Cardio' },
        { name: 'Battle Ropes — Advanced Level 2', muscle: 'Cardio' },
        { name: 'Battle Ropes — Advanced Level 3', muscle: 'Cardio' },
        { name: 'Burpees', muscle: 'Cardio' },
        { name: 'Jump Rope', muscle: 'Cardio' },
        { name: 'Run', muscle: 'Cardio' },
        { name: 'Walk the Line', muscle: 'Cardio' },
        // Core
        { name: 'Ab Wheel Rollout', muscle: 'Core' },
        { name: 'Abdominals', muscle: 'Core' },
        { name: 'DB Twists', muscle: 'Core' },
        { name: 'GHD', muscle: 'Core' },
        { name: 'Hanging Leg Raises', muscle: 'Core' },
        { name: 'Heavy Bag', muscle: 'Core' },
        { name: 'Heels to Heaven', muscle: 'Core' },
        { name: 'High Pull Cable Crunch', muscle: 'Core' },
        { name: 'In & Outs', muscle: 'Core' },
        { name: 'Jumping Jacks', muscle: 'Core' },
        { name: 'Plank', muscle: 'Core' },
        { name: 'Shadow Boxing', muscle: 'Core' },
        { name: 'Side Plank', muscle: 'Core' },
        { name: 'Sit-Ups (AMRAP)', muscle: 'Core' },
        { name: 'Supermans', muscle: 'Core' },
        { name: 'USA Kettlebell Twist', muscle: 'Core' },
        { name: 'USA Twists', muscle: 'Core' }
      ]
    }
    // Future: append low-intensity conditioning sub-categories here.
  ]
};
