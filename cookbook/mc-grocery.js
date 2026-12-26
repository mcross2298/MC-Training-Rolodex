/* ==========================================================================
   mc-grocery.js  —  the merged grocery list: quantity math + ingredient keys
   --------------------------------------------------------------------------
   Audit C-08. `cookbook-home.js` was 4,615 lines and 230 top-level functions
   in one IIFE. The audit assumed the planner was the first thing to lift out
   of it — ~1,350 contiguous lines that "only setTab() calls into". Measuring
   the actual coupling said otherwise: that region references **66** names
   defined elsewhere in the file, so extracting it would mean threading a
   66-entry context object through the seam. Contiguous is not the same as
   separable.

   This region is the opposite: 256 lines that need **five** things from the
   host (`recipes`, `recipeById`, `planMeals`, `loadPantry`, `pantryKey`) and
   hand six back. That's a real seam, so it's the one that moved.

   What lives here: parsing an ingredient amount ("1 1/2", "0.75", "to taste"),
   summing amounts across every planned meal, converting to sensible purchase
   units, and rendering all of that back as a readable quantity. Plus the
   ingredient-identity keying (`category|singularized-name`) that both the
   grocery merge AND Smart Week's ingredient-overlap scoring depend on — which
   is exactly why it belongs in one place rather than being reimplemented on
   either side.

   Wire it up with MCGrocery.configure({...}) before first use; every hook is
   required, because unlike the recipe card there is no sensible no-op default
   for "what's in the plan".

   **Pantry quantities (roadmap: "Real Pantry Inventory," first UI slice).**
   Each row also carries `need: {qty, unit} | null` — a single (qty, unit)
   pair reusable, unmodified, as `MCPantry.compare()`'s `needQty`/`needUnit`
   arguments — but only when exactly one bucket contributed a real number to
   that row. A row this file itself fragments across multiple unit families
   is left `need: null`; the caller (`cookbook-home.js`) falls back to the
   original binary pantry behavior for those, same honesty posture as
   everywhere else in this module.

   Exposed as window.MCGrocery.
   ========================================================================== */
(function () {
  "use strict";
  if (window.MCGrocery) return;

  /* ── host data hooks ─────────────────────────────────────────────────── */
  var H = {
    recipes:      function () { return window.RECIPES || []; },
    recipeById:   function () { return null; },
    planMeals:    function () { return []; },
    loadPantry:   function () { return new Set(); },
    pantryKey:    function (s) { return (s || "").trim().toLowerCase(); },
    // Optional (roadmap §2.2 follow-up) — quantity-aware groceryItemCount().
    // Defaults to "no recorded quantities", which reproduces the original
    // binary-only behavior exactly: every staple suppresses its row.
    loadPantryQty: function () { return {}; }
  };
  function configure(hooks) {
    Object.keys(hooks || {}).forEach(function (k) {
      if (typeof hooks[k] === "function") H[k] = hooks[k];
    });
  }
  // Local aliases so the moved code below reads exactly as it did in place.
  function recipes()          { return H.recipes(); }
  function recipeById(id)     { return H.recipeById(id); }
  function planMeals()        { return H.planMeals(); }
  function loadPantry()       { return H.loadPantry(); }
  function pantryKey(item)    { return H.pantryKey(item); }
  function loadPantryQty()    { return H.loadPantryQty(); }

  /* ── Quantity math (parse → sum → pretty) for the merged grocery list ─ */
  // Parses integers, decimals, and simple/mixed fractions ("1", "0.75",
  // "1/2", "1 1/2"). Non-numeric amounts ("to taste") return null and are
  // listed as-is rather than summed.
  function parseQty(qty) {
    if (qty == null) return null;
    var s = String(qty).trim();
    // Fleet audit C-ENG-011: phone keyboards and recipe sites write "½" and
    // "1 ½"; map them to a/b so they scale like 1/2 instead of passing through.
    s = s.replace(/[\u00bd\u2153\u2154\u00bc\u00be\u215b\u215c\u215d\u215e]/g, function (c) {
      return " " + { "\u00bd": "1/2", "\u2153": "1/3", "\u2154": "2/3", "\u00bc": "1/4", "\u00be": "3/4",
        "\u215b": "1/8", "\u215c": "3/8", "\u215d": "5/8", "\u215e": "7/8" }[c];
    }).trim();
    var m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/);                 // mixed: "1 1/2"
    if (m) return parseInt(m[1], 10) + parseInt(m[2], 10) / parseInt(m[3], 10);
    if ((m = s.match(/^(\d+)\/(\d+)$/))) return parseInt(m[1], 10) / parseInt(m[2], 10);
    if (/^-?\d*\.?\d+$/.test(s)) return parseFloat(s);
    return null;
  }
  function prettyQty(v) {
    var whole = Math.floor(v + 1e-9), frac = v - whole;
    var FRACTIONS = [[1 / 4, "1/4"], [1 / 3, "1/3"], [1 / 2, "1/2"], [2 / 3, "2/3"], [3 / 4, "3/4"]];
    var best = null, bestDiff = 0.06;
    for (var i = 0; i < FRACTIONS.length; i++) {
      var d = Math.abs(frac - FRACTIONS[i][0]);
      if (d < bestDiff) { best = FRACTIONS[i][1]; bestDiff = d; }
    }
    // A real, nonzero amount never reads "0" (the same trap cookbook.js's
    // prettyNumber() closed for scaled amounts) and never reads as a
    // two-decimal figure nobody can shop for ("2.15"): both round UP to the
    // next quarter, this file's standing rule — a little extra is always
    // safe, too little is not.
    if (v > 0 && whole === 0 && frac < 0.06) return "1/4";
    if (frac < 0.06) return String(whole);
    if (frac > 0.94) return String(whole + 1);
    if (best) return (whole > 0 ? whole + " " : "") + best;
    return prettyQty(ceilTo(v, 4));
  }
  // Round up to the next 1/n (n=4 → quarters, n=2 → halves).
  function ceilTo(v, n) { return Math.ceil(v * n - 1e-9) / n; }

  // Unit normalization for the smart merge — CI initiative 2 ("The Ingredient
  // Truth Layer"). This used to be a small local table covering only
  // tsp/tbsp/cup and oz/lb; it's now mc-units.js (window.MCUnits), which adds
  // a metric bridge (g/kg, ml/l), unit-word singularization (clove/cloves →
  // one bucket), a curated count→weight density table for the corpus's
  // highest-frequency produce items, and the aisle model used below. See that
  // file's header for the measured impact and the reasoning behind what it
  // deliberately does NOT try to convert.
  var UNIT_DISPLAY = MCUnits.UNIT_DISPLAY;
  // A value reads cleanly if it's whole or a common kitchen fraction.
  function isCleanAmount(v) {
    var f = v - Math.floor(v + 1e-9);
    if (f < 0.06 || f > 0.94) return true;
    var T = [0.25, 1 / 3, 0.5, 2 / 3, 0.75];
    for (var i = 0; i < T.length; i++) if (Math.abs(f - T[i]) < 0.06) return true;
    return false;
  }
  // Render a convertible bucket's summed base amount in the nicest unit: the
  // largest unit whose value clears its threshold and reads as a clean amount.
  //
  // "As you'd buy" (owner decision, 2026-12-08): the list is read in a store,
  // so a figure must be one a person can pick off a shelf. Measured before
  // this rule, across every recipe's own list at 2 servings: 132 of 1,738
  // rows rendered a two-decimal amount ("2.82 oz Celery") and 2 rendered
  // "0 oz"; a merged week showed "17 2/3 oz" of ground beef and "17 tbsp" of
  // oil. Three rules, all rounding UP:
  //   1. An authored-clean amount still shows exactly as before ("2 tbsp",
  //      "1/4 cup", "1 1/2 lb") — nothing that already read well changes.
  //   2. A pound or more / a cup or more that isn't clean rounds up to the
  //      next quarter of the big unit ("1 1/4 lb", "1 1/4 cups") instead of
  //      dropping to an odd count of the small one.
  //   3. Anything else rounds up to a buyable step: quarter-ounce, whole
  //      grams under an ounce (a few grams of basil is not "1 oz"), half-
  //      tablespoons, quarter-teaspoons, and "pinch" below 1/8 tsp.
  // `need` (the pantry comparison) never reads this string — it carries the
  // exact base amount — so rounding the display cannot skew a comparison.
  function fmtRung(v, rung) { return prettyQty(v) + " " + (v > 1 + 1e-9 ? rung.p : rung.u); }
  function prettyMeasure(base, cls) {
    var ladder = UNIT_DISPLAY[cls];
    if (!(base > 0)) return "0 " + ladder[ladder.length - 1].u;
    var top = base / ladder[0].f;
    if (top >= 1 - 1e-9) {
      return fmtRung(isCleanAmount(top) ? top : ceilTo(top, 4), ladder[0]);
    }
    for (var i = 0; i < ladder.length; i++) {
      var v = base / ladder[i].f;
      if (v >= ladder[i].min - 1e-9 && v >= 0.25 - 1e-9 && isCleanAmount(v)) return fmtRung(v, ladder[i]);
    }
    if (cls === "wt") {
      if (base >= 1) return fmtRung(ceilTo(base, 4), ladder[ladder.length - 1]);
      return Math.max(1, Math.ceil(base / MCUnits.OZ_PER_GRAM - 1e-9)) + " g";
    }
    if (base >= 3) return fmtRung(ceilTo(base / 3, 2), ladder[1]);   // tbsp
    if (base >= 0.25 - 1e-9) return fmtRung(ceilTo(base, 4), ladder[2]);  // tsp
    if (base >= 0.0625) return "1/8 tsp";
    return "pinch";
  }

  // Singularize an item name for merge-key purposes only (display keeps the
  // recipe's original wording). Trivial wording differences like "Chicken
  // breast" vs "Chicken breasts" are the SAME shopping item and must merge —
  // but this is intentionally conservative. Broader "near-identical" fuzzy
  // matching (e.g. "Onion" vs "Red onion", "Lemon" vs "Lemon juice") was
  // tested against the real recipe data and rejected: those are genuinely
  // different items to buy, and auto-merging them would silently under-count
  // the list. True synonyms (same product, different wording) belong in
  // ITEM_ALIASES below instead of a generic fuzzy rule.
  function singularizeForMerge(s) {
    if (/sses$/i.test(s)) return s;              // molasses — invariant, not a plural
    if (/us$/i.test(s)) return s;                // hummus, asparagus — invariant
    if (/ss$/i.test(s)) return s;                // swiss, glass — not a plural "s"
    if (/[a-z]oes$/i.test(s)) return s.slice(0, -2);           // tomatoes -> tomato
    if (/[a-z]ies$/i.test(s) && s.length > 4) return s.slice(0, -3) + "y"; // berries -> berry
    if (/(ch|sh|x)es$/i.test(s)) return s.slice(0, -2);        // peaches -> peach
    if (/[a-z]s$/i.test(s) && s.length > 3) return s.slice(0, -1); // breasts -> breast
    return s;
  }
  // Curated synonym table for items that are the same product but authored
  // with different wording across recipes — NOT auto-detected (see above).
  // Add an entry here only when you've confirmed two item names really are
  // interchangeable at the store; keys/values are matched after lowercasing
  // and singularizing. Empty until specific pairs are confirmed.
  var ITEM_ALIASES = {
    // "fajita chicken seasoning": "fajita seasoning"
    "garlic clove": "garlic"     // #182: 101 lines say "Garlic cloves", 44 say "Garlic" in cloves
  };
  function groceryMergeName(item) {
    var norm = singularizeForMerge(item.toLowerCase().trim());
    return ITEM_ALIASES[norm] || norm;
  }
  // An alias whose old name carried the counting word ("Garlic cloves" with
  // no unit is a count of cloves) has to hand that word to the unit, or the
  // count lands in a different bucket from "Garlic, 2 cloves". Only a bare or
  // size-word unit is rewritten; "Garlic cloves, 1 tbsp" keeps its tbsp.
  var ALIAS_COUNT_UNIT = { "garlic clove": "clove" };
  function aliasCountUnit(item, unit, num) {
    var noun = ALIAS_COUNT_UNIT[singularizeForMerge(item.toLowerCase().trim())];
    var u = unit.toLowerCase();
    if (!noun || !(u === "" || u === "medium" || u === "large" || u === "whole" || u === "small")) return unit;
    var word = (u === "small" ? "small " : "") + noun;
    return num != null && num > 1 ? word + "s" : word;
  }

  // ── Purchase-unit rounding ────────────────────────────────────────────
  // A recipe's cooking measurement ("1/4 cup", "1 tbsp") isn't how the item
  // is actually bought. Two independent rules, both round UP (never down —
  // it's always safe to have a little extra):
  //
  // 1. Discrete units (a size word, a package word, or no unit at all) can't
  //    be bought fractionally — "1/2 small" onion means grab 1. Any unit not
  //    on this list is a real cooking measurement (g, ml, tsp not otherwise
  //    converted, etc.) and is left as the merged amount, unrounded.
  // 2. A curated list of pantry items that are always bought as a single
  //    whole product regardless of how much the recipe calls for — a
  //    seasoning blend is a packet, guacamole is a tub — override the whole
  //    line to "1 <purchase unit>". Deliberately conservative: only named
  //    matches or an explicit "season(ing)" in the item name qualify: this
  //    never applies to a normal bulk ingredient (olive oil, honey, rice…)
  //    just because a fraction looks awkward — the rest of buildGrocery
  //    already leaves those as their real called-for amount.
  // Amounts written as a range or a sum. A range buys its high end (this
  // file's standing rule: round up); "1/4 cup + 1 tbsp" is two amounts. Both
  // used to print as loose text beside the total, never added in.
  function amountsOf(quantity, unit) {
    var n = parseQty(quantity);
    if (n != null) return [{ num: n, unit: unit }];
    var s = String(quantity == null ? "" : quantity).trim();
    var r = s.match(/^([\d.\/ ]+?)\s*[-–]\s*([\d.\/ ]+)$/);
    if (r && parseQty(r[1]) != null && parseQty(r[2]) != null) {
      return [{ num: Math.max(parseQty(r[1]), parseQty(r[2])), unit: unit }];
    }
    var parts = !unit && s.indexOf("+") > 0 ? s.split("+").map(function (t) {
      var m = t.trim().match(/^([\d.\/ ]+?)\s+([a-z]+)$/i), v = m && parseQty(m[1]);
      return v == null ? null : { num: v, unit: m[2] };
    }) : [null];
    return parts.every(Boolean) ? parts : [{ num: null, unit: unit }];
  }

  var DISCRETE_UNIT_RE = /^(|small|medium|large|whole)$|\b(packets?|sachets?|cans?|jars?|boxe?s?|bags?|bottles?|containers?|scoops?|packs?)\b/i;
  function isDiscreteUnit(unit) {
    return DISCRETE_UNIT_RE.test((unit || "").trim().toLowerCase());
  }
  var PANTRY_PURCHASE_UNITS = {
    "ranch dip mix": "packet",
    "taco seasoning": "packet",
    "guacamole": "container",
    "hummus": "container",
    "salsa": "container",
    "prepared salsa": "container",
    "pesto": "container",
    "basil pesto": "container"
  };
  function purchaseUnitFor(item) {
    var norm = groceryMergeName(item);
    if (PANTRY_PURCHASE_UNITS[norm]) return PANTRY_PURCHASE_UNITS[norm];
    if (/season/i.test(item)) return "packet";
    return null;
  }

  // Build the combined shopping list across every planned meal. Quantities for
  // the SAME item are merged into per-item buckets: amounts in a compatible
  // unit family — now including mc-units.js's metric bridge and its curated
  // count→weight density table — are converted to a common base and summed;
  // amounts with no such bridge stay as separate sub-amounts on one line
  // rather than being force-summed into a wrong total. Returns aisles in
  // AISLE_ORDER (a real store layout — see mc-units.js — not the raw
  // Meat/Dairy/Produce/Pantry data-integrity enum), each holding one row per
  // item keyed for check-off.
  function countWord(bk, n) {
    if (n <= 1) return bk.countOne || bk.countUnitRaw;
    if (bk.countMany) return bk.countMany;
    var one = bk.countOne || bk.countUnitRaw;
    // Two "1 clove" lines make "2 cloves". Only a plain word whose plural is
    // an "s" and singularizes back (not leaf, pinch, or a size word).
    return /^[a-z ]*[a-eg-rtuvwz]$/i.test(one) && !isDiscreteUnit(one) &&
      MCUnits.normalizeUnit(one + "s") === bk.countUnit ? one + "s" : one;
  }
  function servingTier(r, serving) {
    var by = r.ingredients_by_serving || {};
    var authored = by["serving_" + serving];
    if (authored) return { list: authored, factor: 1 };
    var base = r.native_serving || (r.scaling_options && r.scaling_options[0]) || 2;
    var list = by["serving_" + base];
    if (!list) { var k = Object.keys(by)[0]; list = k ? by[k] : []; base = k ? (parseFloat(k.slice(8)) || base) : base; }
    var s = Number(serving);
    return { list: list || [], factor: s > 0 ? s / base : 1 };
  }
  function buildGrocery() {
    var items = {}, order = [];
    planMeals().forEach(function (meal) {
      var r = recipeById(meal.id);
      if (!r) return;
      // Fleet audit C-ENG-006: a meal planned at a count with no authored
      // tier (the recipe page's stepper, or the macro-fit chip's 1.18) read
      // an empty list. Scale the native tier instead, as cookbook.js's
      // ingredientsFor() does on the recipe page.
      var tier = servingTier(r, meal.serving);
      var list = tier.list, factor = tier.factor;
      list.forEach(function (ing) {
        var item = (ing.item || "").trim();
        if (!item) return;
        var cat  = ing.category || "Other";
        var mergeName = groceryMergeName(item);
        var ikey = cat + "|" + mergeName;
        var it = items[ikey];
        if (!it) {
          it = items[ikey] = {
            key: ikey, item: item, category: cat,
            aisle: MCUnits.aisleFor(item, cat),
            buckets: {}, bucketOrder: [], texts: [], mealUids: [], derived: []
          };
          order.push(ikey);
        }
        if (it.mealUids.indexOf(meal.uid) < 0) it.mealUids.push(meal.uid);

        amountsOf(ing.quantity, (ing.unit || "").trim()).forEach(function (amt) {
        var num = amt.num, unit = amt.unit;
        if (num != null && factor !== 1) num = num * factor;
        unit = aliasCountUnit(item, unit, num);
        var res = MCUnits.resolveUnit(mergeName, unit, num);
        var bkey = res.kind === "conv" ? ("cls:" + res.cls)
          : res.kind === "count" ? "u:__count__"
          : ("u:" + res.unit);
        var bk = it.buckets[bkey];
        if (!bk) {
          bk = it.buckets[bkey] = res.kind === "conv"
            ? { kind: "conv", cls: res.cls, base: 0, hasNum: false,
                // "As you'd buy": while every number in this bucket came in
                // as a COUNT bridged to weight by the density table, the list
                // shows the count ("2 carrots"), not the estimate. One
                // authored weight, or two different count words, and the row
                // falls back to the weight.
                countOnly: true, countSum: 0, countUnit: null, countUnitRaw: "",
                countOne: "", countMany: "" }
            : { kind: "raw", unit: res.kind === "count" ? "" : res.unit, sum: 0, hasNum: false };
          it.bucketOrder.push(bkey);
        }
        if (num != null && res.kind === "conv") {
          bk.base += res.base;
          bk.hasNum = true;
          var pk = res.pkg, pkWord = pk && !MCUnits.isCountWord(pk.word) ? pk.word : null;
          if ((res.viaDensity || pk) && bk.countOnly) {
            // A package counts in its own size ("2 (16-oz) bags"); two sizes,
            // or a package and a loose weight, fall back to the total weight.
            var cu = pkWord ? "pkg:" + pk.size + " " + pkWord
              : pk ? pk.word : (MCUnits.normalizeUnit(unit) || "");
            if (bk.countUnit === null || bk.countUnit === cu) {
              if (bk.countUnit === null) bk.countUnitRaw = pk ? pk.word : unit;
              bk.countUnit = cu; bk.countSum += num;
              if (pkWord) {
                bk.countOne = "(" + pk.size + ") " + pkWord;
                bk.countMany = bk.countOne + (/(x|ch|sh|s)$/.test(pkWord) ? "es" : "s");
              }
              // Keep one singular and one plural spelling the recipes used, so
              // "1 clove" + "3 cloves" reads "4 cloves" in either order.
              else if (pk) { if (!bk.countOne) bk.countOne = pk.word; }
              else if (unit.trim().toLowerCase() === cu) { if (!bk.countOne) bk.countOne = unit; }
              else if (!bk.countMany) bk.countMany = unit;
            } else bk.countOnly = false;
          } else bk.countOnly = false;
          // A density-derived amount is a judgment call (mc-units.js's DENSITY
          // table), not an authored fact — record how it was arrived at so the
          // UI can show its work rather than present an estimate as if it were
          // an authored quantity. Deduped: the same "N word ≈ Ng" note from two
          // different meals collapses to one line.
          if (pk && !pkWord) {
            var pnote = prettyQty(num) + " " + (pk.word || "each") + " ≈ " + Math.round(res.base / MCUnits.OZ_PER_GRAM) + " g";
            if (it.derived.indexOf(pnote) < 0) it.derived.push(pnote);
          }
          if (res.viaDensity) {
            var note = prettyQty(num) + " " + (MCUnits.normalizeUnit(unit) || "each") +
              " ≈ " + Math.round(num * MCUnits.densityGrams(mergeName, MCUnits.normalizeUnit(unit))) + " g";
            if (it.derived.indexOf(note) < 0) it.derived.push(note);
          }
        } else if (num != null) {
          bk.sum += num;
          bk.hasNum = true;
        } else if (ing.quantity != null && String(ing.quantity).trim()) {
          it.texts.push(String(ing.quantity).trim() + (unit ? " " + unit : ""));
        }
        });
      });
    });

    // Group items into aisles (AISLE_ORDER first, then any extras — there
    // shouldn't be any, aisleFor() is total over Meat/Dairy/Produce/Pantry,
    // but a future fifth ingredient.category value should still render
    // rather than silently vanish).
    var groups = {};
    order.forEach(function (ikey) {
      var it = items[ikey];
      (groups[it.aisle] = groups[it.aisle] || []).push(it);
    });
    var aisles = MCUnits.AISLE_ORDER.filter(function (a) { return groups[a]; })
      .concat(Object.keys(groups).filter(function (a) { return MCUnits.AISLE_ORDER.indexOf(a) < 0; }));

    return aisles.map(function (aisle) {
      return {
        aisle: aisle,
        rows: groups[aisle].map(function (it) {
          var parts = [];
          it.bucketOrder.forEach(function (bkey) {
            var bk = it.buckets[bkey];
            if (bk.kind === "conv") {
              if (bk.hasNum && bk.base > 0 && bk.countOnly && bk.countSum > 0) {
                var cn = Math.ceil(bk.countSum - 1e-9);
                var cw = bk.countUnit === "each" ? "" : countWord(bk, cn);
                parts.push(cn + (cw ? " " + cw : ""));
              } else if (bk.hasNum && bk.base > 0) parts.push(prettyMeasure(bk.base, bk.cls));
            } else if (bk.hasNum && bk.sum > 0) {
              var shown = isDiscreteUnit(bk.unit) ? Math.ceil(bk.sum - 1e-9) : prettyQty(bk.sum);
              parts.push(shown + (bk.unit ? " " + bk.unit : ""));
            }
          });
          if (it.texts.length) {
            var uniq = it.texts.filter(function (t, i) { return it.texts.indexOf(t) === i; });
            parts.push(uniq.join(", "));
          }
          var qty = parts.join(" · ");
          var pu = parts.length ? purchaseUnitFor(it.item) : null;
          if (pu) {
            // Two recipes that each empty a packet need two. A spoonful or a
            // weight still means one.
            var packs = it.bucketOrder.reduce(function (n, bkey) {
              var b = it.buckets[bkey];
              return n + (b.kind === "raw" && b.hasNum && isDiscreteUnit(b.unit) ? b.sum : 0);
            }, 0);
            packs = Math.max(1, Math.ceil(packs - 1e-9));
            qty = packs + " " + pu + (packs > 1 ? "s" : "");
          }

          // Pantry-quantity comparison (roadmap: "Real Pantry Inventory") needs
          // a single (qty, unit) pair that re-resolves through the exact same
          // MCUnits.resolveUnit() bucketing that produced it, rather than a
          // caller re-parsing the formatted `qty` string above. Only possible
          // when exactly one bucket carried a real number — a row fragmented
          // across multiple unit families is left uncomparable here, same
          // "leave it fragmented rather than guess" honesty mc-units.js itself
          // applies. "tsp"/"oz" are each that family's base unit at f:1
          // (mc-units.js's own UNIT_DEFS), so resolveUnit(mergeName, "tsp", x)
          // reproduces base === x exactly — no precision lost, no density
          // re-derivation (a literal unit hit is checked before density).
          var need = null;
          if (it.bucketOrder.length === 1) {
            var onlyBk = it.buckets[it.bucketOrder[0]];
            if (onlyBk.kind === "conv" && onlyBk.hasNum && onlyBk.base > 0) {
              need = { qty: onlyBk.base, unit: onlyBk.cls === "vol" ? "tsp" : "oz" };
            } else if (onlyBk.kind === "raw" && onlyBk.hasNum && onlyBk.sum > 0) {
              need = { qty: onlyBk.sum, unit: onlyBk.unit };
            }
          }

          return {
            key: it.key, item: it.item, qty: qty, mealUids: it.mealUids,
            derived: it.derived.length ? it.derived : null,
            need: need
          };
        })
      };
    });
  }
  // True once every meal that contributed this item has been marked
  // completed — the "split-trip" signal that it's already been used up.
  function groceryRowAllDone(row) {
    if (!row.mealUids || !row.mealUids.length) return false;
    var plan = planMeals();
    return row.mealUids.every(function (uid) {
      var m = plan.filter(function (x) { return x.uid === uid; })[0];
      return !!(m && m.completed);
    });
  }
  // Count only what you'd still actually need to buy. Quantity-aware as of
  // the roadmap §2.2 follow-up: a staple whose recorded amount is genuinely
  // short of the merged week's `need` still counts (MCPantry.compare()'s
  // "short" result, the exact same comparison the This Week grocery pane
  // already uses per-row) — an unquantified staple, or a row this file
  // itself couldn't reduce to one comparable `need` (see buildGrocery()'s
  // own header), falls straight back to the original "any staple flag
  // suppresses the row" behavior, same honesty posture as everywhere else.
  function groceryItemCount() {
    var pantry = loadPantry(), qtyMap = loadPantryQty();
    return buildGrocery().reduce(function (n, c) {
      return n + c.rows.filter(function (row) {
        if (groceryRowAllDone(row)) return false;
        var k = pantryKey(row.item);
        if (!pantry.has(k)) return true;
        var entry = qtyMap[k];
        if (row.need && entry && entry.qty != null && window.MCPantry) {
          var cmp = MCPantry.compare(groceryMergeName(row.item), row.need.qty, row.need.unit, entry.qty, entry.unit);
          return cmp.status === "short";
        }
        return false;
      }).length;
    }, 0);
  }

  // Ingredient identity for overlap scoring below — same items regardless of
  // which authored serving tier we read, since scaling only changes
  // quantity, not what's on the list (see recipes-data.js's data model).
  // Keyed the same way buildGrocery() keys a merged row (category + lower-
  // cased item name) so "shares an ingredient" means the same thing here as
  // it does on the actual grocery list.
  function recipeIngredientKeys(r) {
    var by = r.ingredients_by_serving || {};
    var list = by[Object.keys(by)[0]] || [];
    var keys = {};
    list.forEach(function (ing) {
      var item = (ing.item || "").trim();
      if (!item) return;
      keys[(ing.category || "Other") + "|" + groceryMergeName(item)] = true;
    });
    return keys;
  }
  function mergeIngredientKeys(target, keys) {
    Object.keys(keys).forEach(function (k) { target[k] = true; });
  }
  window.MCGrocery = {
    configure: configure,
    buildGrocery: buildGrocery,
    groceryItemCount: groceryItemCount,
    groceryMergeName: groceryMergeName,
    groceryRowAllDone: groceryRowAllDone,
    recipeIngredientKeys: recipeIngredientKeys,
    mergeIngredientKeys: mergeIngredientKeys,
    // exposed for tests / future callers, not currently used outside
    parseQty: parseQty,
    amountsOf: amountsOf,
    servingTier: servingTier,
    prettyQty: prettyQty,
    prettyMeasure: prettyMeasure,
    purchaseUnitFor: purchaseUnitFor
  };
})();
