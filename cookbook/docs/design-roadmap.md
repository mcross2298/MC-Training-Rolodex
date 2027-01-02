# Cookbook design pass (Beyond the fixes, Cookbook phases)

Opened 2026-12-19. The "Beyond the fixes" review (private artifact, Dec 12)
planned design work for all three apps. The owner's Dec 13 answers set the
order (MC Training, Cross Household, then the Cookbook), the 48px/8px touch
standard, and a 13px text floor for the Cookbook. MC Training shipped its
phases D0–D5 on Dec 14 and Cross Household its own on Dec 14–15. On Dec 19
the owner asked for the Cookbook's phases to be finished.

## What the code does today (390x844, no saved data)

- **Touch floor.** `tools/check-a11y.mjs` gates 44px, not 48. It has no
  spacing pass and no text-size pass.
- **Food on screen.** No recipe has a photo (`photo` is absent on all 318).
  Cards show an emoji band, and Home's Tonight pick shows an emoji and a
  title. The recipe hero renders nothing without a photo.
- **Home.** The Today card holds the Tonight pick as a tinted card inside a
  tinted card. Running timers float in a rail above the tab bar.
- **Recipe header.** One sticky block holds Back, three pill styles (Cook,
  Save, + Week), the tags, the photo button, the title, the times, the
  scaling toggle, the stepper and a note. Back, Log and Home also float at
  the bottom of the page.

## Decisions

1. **Floors.** 48px controls with 8px between them and 13px text, the
   owner's standard (Dec 13). Each check is a ratchet seeded at today's count
   and lowered as screens are fixed. Text inputs are measured by height only.
2. **Food art is an illustration per dish category (11), tinted with the
   recipe's accent.** `MCCards.artFor(r)` returns it. `photoFor()` is not
   changed: it still answers "is there a photo", and every surface shows the
   photo when there is one and the art otherwise. No `photo` field is
   written to any recipe.
3. **Home: one card style.** The Tonight pick is the card's own content, with
   the art band on top and its title across the full width, not a card
   nested inside another card. Behaviour is unchanged: Add to tonight, Show
   another.
4. **Timers fold into the tab bar on the shell.** The bar shows the soonest
   timer as a chip between Cookbook and Tracker (with a "+N" count when there
   are more). Tapping it dismisses a ringing timer or opens the recipe step,
   the same as a rail pill. The rail stays on standalone pages and in
   Cooking Mode, which have no tab bar.
5. **Recipe header.** The hero always renders: the photo, or the art. It
   carries Back, the heart, the category line and the title. Below it are a
   stats row (time, calories and protein a serving), one primary
   **Start cooking**, and quiet icon buttons (add to This Week, add a
   photo). The header no longer sticks: only the sub-tab bar does, so a cook
   reading the steps gets the screen back.

## Phases

- **CK1** Checks first: 48px, 8px and 13px passes in `check-a11y.mjs`.
- **CK2** Controls and text brought up to the floors, ratchets lowered.
- **CK3** `artFor()` and the 11 illustrations; cards and the hero use them.
- **CK4** Home: the Today card restyled, the timer chip in the tab bar.
- **CK5** Recipe header and hero.
- **CK6** Quick Tour copy, `build-sw.py`, every gate, the PR.

## Status

CK1–CK6 built on `claude/vibrant-bell-iu1e7q` (2026-12-19), in review.

- `check-a11y.mjs`: touch targets 95 -> 0, overlays 65 -> 0, spacing
  19 -> 0, text 94 -> 0. Every ceiling is 0.
- Food art: 11 drawings and a plate, in `mc-cards.js`. Cards, Home's
  Tonight pick and the recipe hero use it; a photo still wins everywhere.
- Home: the pick is the Today card's own content, under its art. Timers on
  the shell are one chip in the tab bar.
- Recipe: the hero always renders; one Start cooking; 48px icons for This
  Week and a photo; only the sub-tabs stick.
- Not measured: how the drawings read on a real phone in a kitchen, and
  whether the owner wants different art for any category. Each drawing is
  one entry in `ART` in `mc-cards.js`.
