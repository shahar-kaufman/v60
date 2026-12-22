# Flavour profile per coffee: proposal

## Verdict
**Build a small version. The full idea as usually imagined (each origin/process has a known shape, and the app steers the cup to it) does not hold up.** Two reasons:

1. The sliders are relative. "0 = just right" is already measured from what the owner wants. An absolute target taken from origin or process, applied on top of a fresh rating, would overrule what the owner just tasted.
2. I found no evidence good enough to drive recipes from process or origin (see Sources). Lots of the same kind differ too much.

What does hold up: the **shape is an estimate** that gives a starting picture, and the **owner's change to it is real data**. If the owner says "more body in this coffee", every older rating of that coffee moves by one step, and the existing engine finds the right change by itself. This is the only part that touches recipes.

Prototype: `design/app/` (changes: `design/prototype.diff`). All 118 existing unit tests pass. With no goal set, 3,600 of 3,600 simulated suggestions are identical to today's.

---

## 1. Which axes
Four, a diamond: **acidity (top), sweetness (right), body (bottom), bitterness (left)**.

- They are the existing sliders, so every point drawn on the cup's line was measured by the owner. No new question.
- Dryness is left out: it is a flaw, never a goal. It stays in the rating and the diagnosis.
- No fifth axis. "Aroma" or "aftertaste" would make a pentagon, but nobody rates them, so that corner would be invented. The owner allowed "any polygon".
- Bitterness stays although it is mostly unwanted: how much is right really differs between a light and a dark roast.

## 2. Where the target comes from
`target = estimate(roast, process) + coffee.goal`

**Estimate**, levels 1..5, always labelled `הערכה`:

| | acidity | sweetness | body | bitterness |
|---|---|---|---|---|
| light | 4 | 3 | 2 | 2 |
| medium | 3 | 3 | 3 | 3 |
| dark | 2 | 2 | 4 | 4 |
| process is natural | -1 | | +1 | |

- No entry for honey, anaerobic, origin or variety: no usable evidence, so no adjustment.
- Washed and unknown get the plain roast shape. So the owner's washed Rwanda and the blend look **the same** until edited, and that is honest.
- The estimate changes **no recipe**. It is a picture and the reference for "more / less".

**The owner's goal**: per axis less / as expected / more. No numbers to type.

Rejected sources: the bag's notes ("berries" says nothing about how much acidity; and the owner's bags have none); the owner's best cup (with relative ratings, a best cup is always "on target", so it holds no shape).

## 3. What the target changes
Exact fields (all optional, missing = `{}`):

- `coffee.goal = { acidity?, sweetness?, body?, bitterness? }`, values `-1 | 1`. Only what the owner changed, so correcting the roast later moves the estimate and keeps the goal.
- `brew.tasting.goal`: copy of `coffee.goal` when the cup was first rated. Kept when the rating is corrected later.
- `coffee.locked.goal`: the goal "my recipe" was saved for.
- `GOAL_STEP = 3` slider units per step: the smallest distance the engine already treats as a flaw (`DEAD_ZONE + 1`). An assumption, so confidence is capped at 2.

Engine changes (`js/core/engine.js`, new `js/core/profile.js`):

| Function | Today | New |
|---|---|---|
| `onGoal(brew, goal)` new | | For each axis whose goal moved since the rating: `value -= 3 * move`, clamped to ±10, hot and cooled. **The score is never touched.** Stored data is not rewritten. If the axis was "just right" as rated, the follow-up question is pre-answered (less acidity = `fruity`, less bitterness = `roasty`, more body = `watery`, more sweetness = `clean`), since this is a wish, not a flaw |
| `suggest` | uses brews as rated | first maps all brews through `onGoal` |
| `suggest`, no ratings yet | first recipe | first recipe plus the **one** change `options()` would make for a cup one step off the goal; note `goal`. Skipped for body when the strength habit already moved the ratio |
| `diagnoseGroup` | averages the ratings | a flaw that was really tasted comes first; the goal is chased only when the cup as rated had none |
| confidence | 1..3 | at most 2 when the change comes from the goal |
| `suggest` result | | `toGoal: [{axis, dir}]` for the wording |
| `updateLock` | a new perfect cup replaces "my recipe" only if its score is not lower | also replaces it when "my recipe" was saved for another goal; "perfect" is measured against today's goal |
| `setGoal(coffee, goal, now)` new | | saves the goal; if "my recipe" was saved for another goal, starts exploring and keeps it as the recipe to beat |
| `stopExploring` | back to my recipe | also restores the goal it was saved for |
| `lockFrom` | | also stores `goal` |
| `cleanCoffee`, `cleanBrew` (backup) | | keep only known axes with ±1 |

### The same rating, different coffees (`node cases.mjs`, output in `cases.txt`)
Cup rated all "just right", 8.5, saved as my recipe. The goal is set afterwards:

| Coffee | Today | New |
|---|---|---|
| Rwanda washed, no goal | locked | locked (same) |
| Rwanda washed, more body | locked | ratio 1:16 to 1:15 |
| Guji natural, more acidity | locked | 95° to 93° |
| Blend, less acidity | locked | smaller first pour |
| Dark, less bitterness | locked | 87° to 85° |

Today the only way out of "locked" is `הצעה לשינוי בכל זאת`, which gives **every** coffee the same first experiment (smaller first pour), whatever the owner misses. Note: these differ because the **goal** differs, not because the app knows Rwanda from Guji.

Before the first cup the same goals give the same four changes, already in recipe 1.
With a real flaw (body -4) both versions say 1:16 to 1:15 for the light coffees: the goal does not hide a flaw.

### Simulated owners (`node sim.mjs 800 rules`, `node sim.mjs 300 lab`)
The owner's taste is 3 units from the default cup on one axis. Slider noise sd 0.8, max 12 brews (never = 13). Owners whom no recipe in a grid of reachable ones can satisfy are left out. Two worlds: "rules" = the app's rules are right; "lab" = closer to the drip studies (strength raises sour and bitter and lowers sweet, pour split does nothing, temperature is weak). **Effect sizes are my assumptions**, and "rules" shares the engine's beliefs, so it flatters every arm.

Brews until a truly good cup, mean / median:

| | rules | lab |
|---|---|---|
| **New coffee.** Today | 5.7 / 3 | 6.7 / 4 |
| Goal set correctly | 4.8 / 2 | 6.4 / 4 |
| Goal set the wrong way | 6.8 / 5 | 7.4 / 7 |
| **Saved good cup, now wants it a step different.** Today: asks for a change | 4.1 / 4 | 7.1 / 6 |
| Today: goes back and re-rates the old cup | **2.2 / 1** | **6.0 / 3** |
| Goal edited | 2.6 / 1 | 6.2 / 3 |
| Goal edited, wrong axis | 4.8 / 4 | 6.9 / 6 |

What this says:
- **New coffee: a small gain** (0.9 brews in the friendly world, 0.3 in the other). Ratings already teach the engine the owner's taste within a few cups.
- **A wrong goal costs about one brew** (1.1 and 0.7).
- **A good cup that should be a bit different: a clear gain** over asking for a change (1.5 and 0.9 brews).
- **But the same gain exists today** by re-rating the old cup, slightly better in both worlds. The goal is not a stronger engine. It is the understandable way to do this without falsifying an old rating.
- Some wishes have no lever: in "lab", "more sweetness" is almost never reached (11.5 of 13) with or without a goal. The app must not promise that every shape is reachable.

**Tried and dropped:** letting the estimate choose the direction of experiments. It helps only if the wish happens to match the estimate (3.9 to 1.6 "rules", 6.8 to 6.0 "lab"); if unrelated it does nothing (4.00/4.02, 7.05/7.22). Asking once is better than guessing. Code is in the prototype behind `FLAGS.lead = false`; do not ship it.
**Also tried:** lowering the old score by 1 when the goal moves. No clear effect (2.4 and 6.2), and it would show a score nobody gave.

## 4. Where it is drawn
**One place: the coffee details screen** (the three-line button the owner asked for, pencil on top). Not on the brew screen, not in the rating.

- Target: dashed `--mark` outline with a light fill. Last cup: solid `--ink` line. Dots: `--good` when on target. Told apart by dash and fill, not only by colour. No new colours.
- "Just right" (±2) is drawn **exactly on** the target; a counted flaw is at least one ring away. So a visible gap always means something.
- Under the drawing the same thing in words. This is what makes it readable in two seconds; the picture alone is not. Radar charts are widely criticised (shape depends on axis order, area exaggerates), so no number or claim is based on area.
- Inline SVG, `viewBox 260x224`, no inline style (strict CSP), names inside the SVG so RTL cannot shuffle them, `role="img"` with a full text label.
- Looked at in 393 and 320 px: no sideways scroll, no console errors. Fixed after looking: `כמו בהערכה` wrapped at 320 (now `כצפוי`), and a very bitter cup ran into the axis name (limited to 5.4).

Texts:

| Where | Text |
|---|---|
| Card title, badge | `פרופיל טעמים` · `הערכה` |
| Key | `היעד` · `הכוס האחרונה` |
| Line under it | `הכוס האחרונה על היעד` / `לעומת היעד: פחות גוף, יותר מרירות` |
| Source | `הצורה מוערכת לפי קלייה בהירה ועיבוד טבעי.` + `היעד שנבחר: יותר גוף.` |
| Button | `שינוי היעד` |
| Sheet | `איזה טעם מחפשים בקפה הזה?` / `עדיף לשנות מדד אחד. המתכון ישתנה בהתאם.` / per axis `פחות` `כצפוי` `יותר` / `שמירה` |
| Same sheet from `הצעה לשינוי בכל זאת` | extra button `בלי יעד, רק ניסוי קטן` (= today's behaviour) |
| Toast | `היעד נשמר. המתכון הבא הותאם אליו.` |
| Advice title, text | `לקראת היעד: יותר גוף` / `הכוס הייתה טובה, ואחריה היעד השתנה. גודל הצעד הוא הערכה.` |
| Why (ratio) | `היחס בין קפה למים הוא הדרך הישירה לשנות את הגוף. טחינה הייתה משנה גם את שאר הטעם.` |
| First recipe note | `המתכון הותאם ליעד שנבחר לקפה הזה.` |
| Rating screen, only if a goal was set | `היעד בקפה הזה: יותר גוף. ״בדיוק נכון״ הוא ביחס אליו.` |

Still to do: the summary for Claude should list the goal, and a wording pass on the other "why" texts for wishes (most were written for flaws).

## 5. No extra steps in the rating
Zero taps. One line of text appears only if the owner set a goal. The estimate is never shown while rating, on purpose: telling a home user "this coffee should be acidic" would steer the answer.

## 6. Existing coffees and ratings
Nothing is migrated. A missing goal means "as expected", `onGoal` returns the brew unchanged, suggestions are identical. Every existing coffee has a roast, so it gets a shape at once. Old backups load. An older app version reading a new backup ignores the new fields (its validation does not check unknown ones). `schema` stays 1.

## 7. Smallest version and fallback
**Recommended version:** everything above, about 200 lines in 7 files, one of them new.

**Fallback, if the drawing is judged to be decoration:** drop the diamond and the estimate table, keep `coffee.goal`, the engine rules and the sheet, opened from `הצעה לשינוי בכל זאת` and from the coffee details, with the sentence `היעד שנבחר: יותר גוף`. The simulated results are identical, because the estimate never touches a recipe. This is also the right first commit.

---

## Known weak points
1. **The estimate is close to decoration.** It only makes coffees look different. Its value is the owner's picture of the coffee, not better brews.
2. **`GOAL_STEP = 3` is a convention**, not a measurement.
3. **The old score still counts.** After a goal change, a new cup scored a point lower than the old one, and still short of the goal, is judged "worse": the app goes back and tries the grind instead of going further in ratio (`check.mjs`: goal more body, rated body -4, 7.5 against 8.5).
4. `יותר` / `פחות` has one step. Wanting even more is said by rating the next cup "too little".
5. The dark column's body 4 has no direct source. It follows the app's own stronger dark recipe (1:15 against 1:16).
6. The owner does not know the roast level of the bags, so the shape rests on a guessed input.

## Sources
PMC could not be opened from here (network rules), so papers were read **only through search extracts and abstracts**. Check them before quoting numbers in the app.

- Strength and extraction shape drip coffee, temperature (87 to 93°) has little effect **at fixed strength and extraction**: [Batali et al. 2020](https://www.nature.com/articles/s41598-020-73341-4). The app's temperature steps change extraction too, so this does not refute them, but they are probably weak.
- Sweetness falls as strength rises at every roast; more bitter and sour at higher strength: Frost, Ristenpart, Guinard 2020, DOI 10.1111/1750-3841.15326, as summarised in [PMC7536440](https://pmc.ncbi.nlm.nih.gov/articles/PMC7536440). So "more body" by ratio costs some sweetness.
- People differ: two groups of drinkers with different preferences for strength and acidity: [Cotter et al. 2021](https://www.pubmed.gov/33340109/). Supports a goal set by the owner.
- Darker roast: less perceived acidity, less sugar: [PMC10074501](https://pmc.ncbi.nlm.nih.gov/articles/PMC10074501); less acidity, more bitterness: [Colombian standard, quoted here](https://arxiv.org/pdf/1602.01370). Body against roast: **no clear source found**.
- Natural: more body, washed: more acidity (Sidama, Yirgacheffe): [CGIAR](https://cgspace.cgiar.org/items/86c65548-877a-4138-a3a0-0edd65a7a4c0), [IITA](https://biblio1.iita.org/handle/20.500.12478/6856). Regional studies, not strong.
- Against process and origin as a rule: Rwanda lots described both as sparkling and as heavy-bodied ([Sweet Maria's](https://www.sweetmarias.com/collections/africa?page=7) and other sellers in the same search); honey coffees with higher or lower acidity depending on drying ([Coffee Review](https://www.coffeereview.com/honey-and-pulped-natural-coffees/)).
- Pour split (4:6 method): brewers' claims only, **no controlled test found**: [method](https://honestcoffeeguide.com/brew-recipes/tetsu-kasuya-4-6-method/), [criticism](https://www.home-barista.com/brewing/science-behind-kasuya-4-6-method-t75697.html). The app already relies on it.
- Radar chart criticism: [Observable](https://observablehq.com/blog/avoid-radar-charts), [Scott Logic](https://blog.scottlogic.com/2011/09/23/a-critique-of-radar-charts).

## Files (all under `design/`)
`app/` prototype · `orig/` untouched copy · `prototype.diff` · `cases.mjs`, `cases.txt` · `sim.mjs`, `sim-rules.txt`, `sim-lab.txt` · `check.mjs` (lock, goal and backup checks) · `shot.mjs`, `shots/` (`info-*`, `goal-*`, `home-after-*`, `taste-*` at 393 and 320)
