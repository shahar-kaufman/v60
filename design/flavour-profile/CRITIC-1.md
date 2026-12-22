# Critic, round 1: a flavour target per coffee

Position: a target polygon that is subtracted from the ratings makes the app worse. A small, chosen aim per coffee, used only where the engine is undecided today, is defensible. A polygon may exist as a picture if it obeys the conditions in section 4.

Evidence labels: **[run]** = I ran the engine in `critic/`; **[code]** = read in HEAD 0dc2c0c; **[src]** = literature. Full papers could not be opened (nature.com, PMC and sca.coffee are blocked here), so [src] rests on abstracts and search excerpts. Re-check before quoting any of it in the app.

## 1. How the engine reacts

The sliders are deviations: `0` already means "as this coffee should be". `deviation = cup - private ideal`. Subtracting a target from that subtracts the ideal twice.

| Place | What it does with 0 | Trap if a target is added |
|---|---|---|
| `effectiveTaste` engine.js:24 | Averages hot and cooled cups; promotes a flaw seen once to +-3 | Shift before or after this step gives different results; dryness is clamped at 0 |
| `allJustRight` / `isPerfect` :37, :40 | Raw values must be within +-2 | A target offset above 2 on one axis makes "perfect" impossible at 0 |
| `diagnose` :81 | Fixed dead zone 2; `severity` 2 at 6 | An offset moves cups over both thresholds; severity 2 doubles the grind step |
| `crossing` :259 and `evaluate` :277 | Compare distance from 0 and signs | "The change helped / went too far" is recomputed for every old cup |
| `bestGroup` / `totalDefect` :46, :304 | Ties broken by flaws from 0 | The recipe to continue from can change |
| `updateLock` :520 | Runs on each save, including a correction | Correcting an old note can delete "my recipe" (`UNLOCKED`) |
| `declineOf` :562 | Two weaker cups with the same flaw | A target invents a shared flaw, so a false decline |
| `suggest` :363 | A locked coffee returns before any diagnosis | A target has **no effect** on a locked coffee. That is where a good coffee ends up |
| `options` :218 | `perfect` / `unclear` always try `split +1` ("sweeter") | The one place that is really undecided. This is the right hook |
| `firstRecipe` recipe.js:56 | Uses roast, not origin or process | A process-based temperature or ratio would need a source |
| `calibration` :32 | Learns grind from the same `process`, by exact string | "Fully washed" is not "שטוף" (see 2.6) |
| `explain.js` 13-49 | Titles say "too much / too little" | With an offset the screen says "flat" about an axis rated "just right" |
| `brewDetail` bars, `LEVEL` app.js:314 | Green when within +-2 | Bars and diagnosis would contradict each other on one screen |
| `summary.js:19` | Tells Claude "0 = just right" | False if targets are absolute. An aim needs its own line |
| `backup.js:36` `cleanCoffee` | Unknown fields pass through | `"junk"` and `{acidity:"NaN", sweetness:1e9}` survive a restore **[run]**, then reach drawing code. Must be validated and dropped; do not reject the file or raise `SCHEMA` (old apps would refuse it) |

Everything is recomputed from history on each call. Any target inside `diagnose` therefore rewrites the meaning of all old cups when it is set or edited.

**[run]** Results with a target subtracted (natural = acidity 2, sweetness 4, body 2, bitterness -3; washed = 4, 1, -3, -3):
- All sliders 0, score 9. Today: locked. Natural and washed: no lock, "over-extracted", grind 21 -> 23 with confidence 2. A 9/10 cup gets "fixed".
- One three-cup history. Today: temp 95 -> 97. Same cups with the natural or washed target: 95 -> 93, confidence 3. The advice reverses and sounds surer.
- Two locked-recipe cups at 7 with all sliders 0. Today: no decline. With the target: decline reported.
- Correcting a locked cup with the target active removes the lock.

**[run]** Simulated drinker with a private ideal, 1500 coffees, 10 cups. The cup model is linear and my assumption, so read the direction and not the size:

| Rater / engine | True flaw points in cup 10 | Locked within 10 cups |
|---|---|---|
| Relative rating, today's engine | 2.12 | 53% |
| Relative rating, target subtracted | 3.38 | 18% |
| Absolute rating, today's engine | 2.65 | 20% |
| Absolute rating, target subtracted | 2.12 | 53% |

So subtraction is right only if the sliders become absolute ("how much acidity"). That changes the rating, breaks every old rating, and is harder for a home user. Pick one scale; mixing them is the bug.

## 2. Strongest arguments against

1. **The profile is already in the scale.** "Just right" is judged per coffee by the drinker. A target adds information only if it changes what the drinker means by 0, or acts where the sliders say nothing.
2. **Brewing has few degrees of freedom; a polygon promises four or five.**
   - The UC Davis drip work varies strength (TDS) and extraction (PE). Both shaped the profile; brew temperature at fixed TDS and PE had no appreciable impact [src: [Batali 2020](https://www.nature.com/articles/s41598-020-73341-4)]. That leaves two main factors.
   - Reported trends: more bitter and sour at higher TDS, sweeter at lower TDS, for all three roasts [src: Frost 2020, as summarised in Batali 2020]; high TDS with low PE most sour [src: [SCA 25](https://www.sca.coffee/sca-news/25/issue-13/towards-a-new-brewing-chart)]. The axes move together, not one by one.
   - **[run]** Sign sketch over 16 "each axis clearly up or down" wishes. TDS and PE alone reach 4. The engine's own claims (grind, temp, ratio) reach 8; with `split`, 14. The coefficients are mine; the rank limit is not. "More acidity and more sweetness, rest unchanged" was unreachable in all three.
   - The third direction (acid against sweet) rests on `split`, the 4:6 idea. I found recipe guides and a sceptical [forum thread](https://www.home-barista.com/brewing/science-behind-kasuya-4-6-method-t75697.html), no controlled sensory test.
3. **No honest source for the numbers.** Process does shift taste: in a trained-panel espresso study, natural was highest in sweetness and strong in body, washed highest in acidity and low in body [src: [Choi and Yoon 2011](https://koreascience.or.kr/article/JAKO201111436235780.page)]. That is a direction from one Brazilian farm, as espresso. It gives no value like "sweetness 7" for a Guji natural or a Nyakibanda washed. Roast and notes are not on the owner's bags, and `roast` defaults to `light` in the form.
4. **"Ideal" belongs to the drinker as well.** 118 black-coffee drinkers split into two clusters with different preferred strength [src: [Cotter 2021](https://doi.org/10.1111/1750-3841.15561)]. A target by origin can be the opposite of what the owner likes.
5. **A polygon is slower to read than the bars already there.** A review in [Waldner 2019](https://www.cg.tuwien.ac.at/research/publications/2019/waldner-2019-rld/waldner-2019-rld-paper.pdf) cites several studies where radial charts were less effective than linear ones; area also exaggerates differences. At 320 px it needs Hebrew labels on every corner. With relative data the target is always the same regular ring, so different coffees would *not* get different shapes.
6. **Plumbing fails quietly.** `parseBag` maps only exact words: "Fully washed" and "Red Honey" stay raw text **[run]**. A process lookup would miss the Rwanda coffee. The same mismatch already breaks `calibration`: "שטוף" learned -2 clicks from the washed coffee, "Fully washed" learned +1 from a mix **[run]**.
7. **Hand-editing five values is a cupping form.** The owner is not a cupper and brews one-handed. Nobody can say whether a target acidity of 3 or 4 is right, and nothing in the app would ever show that it was wrong.

Fair counterpoint: today a perfect natural, washed or dark cup all get the same "try sweeter" experiment (`split 0 -> 1`) **[run]**. The owner's complaint is real there.

## 3. The smallest version I would defend: one aim per coffee

**Field:** `coffee.aim`: `lively` | `sweet` | `body` | absent. On the coffee screen, one row of three buttons: "מה חשוב בקפה הזה?" חיות / מתיקות / גוף. Tap again to clear. No numbers. These are the three directions the engine can already act on (kinds `flat`, `lowSweet`, `weak`).

**Prefill:** none silently. If the process is recognised, mark the typical button "אופייני (הערכה)": natural -> sweet, washed -> lively. Nothing changes until it is tapped. Origin is not used.

**What it changes:**
1. In `options`, for `perfect` and `unclear` only: use the option list of the chosen direction, with confidence 1 and its own reason, "לפי מה שבחרת כחשוב בקפה הזה".
2. One line above the sliders, no tap: "בקפה הזה חשובה: מתיקות". It reminds the drinker what "just right" refers to.
3. One line in the summary.

**What it never changes:** rating values, `diagnose`, `isPerfect`, `updateLock`, `declineOf`, old cups. A real flaw always wins over the aim.

**[run]** Prototype in `critic/aim/`, 5 changed lines. 116 of 117 unit tests pass; the one failure is the service-worker file hash, which needs a build.

| Aim | Perfect cup, "suggest anyway" | Unclear twice | Sour cup |
|---|---|---|---|
| none (today) | split 0 -> 1 | split 0 -> 1 | grind 21 -> 19 |
| lively | temp 95 -> 93 | temp 95 -> 93 | grind 21 -> 19 |
| sweet | split 0 -> 1 | split 0 -> 1 | grind 21 -> 19 |
| body | ratio 16 -> 15 | ratio 16 -> 15 | grind 21 -> 19 |

**If the owner must have a polygon:** draw it on the coffee page only, never on the rating screen, as `reference shape + slider deviation`, labelled הערכה. This uses the ratings without double counting and gives each coffee its own shape. It is a picture; the aim does the work. Four axes, no dryness.

**Fallback:** keep the aim, drop the polygon. If the aim also fails, ship only the process normalisation (2.6), which improves the first grind for a new coffee.

**Weak points of my version:** it matters only in `perfect` and `unclear`; it is not the polygon that was asked for; "sweet" gives the same result as today.

## 4. Acceptance tests

1. **No aim, no change.** For coffees without the new field, `suggest`, `updateLock` and `declineOf` return deep-equal results to HEAD over at least 1000 random histories.
2. **No double counting.** For every possible profile: one cup with all sliders 0 and score 9 is `isPerfect`, locks, and gets no "fix".
3. **Editing is safe.** Setting, editing or clearing the profile never removes "my recipe", never creates a decline, and never changes the stored or displayed rating or diagnosis title of an old cup.
4. **It does something.** At least two pairs of coffees with identical history and different profiles get a different next recipe, and in each the direction agrees with the profile per `effectText`. "Different" alone does not count.
5. **A flaw wins.** For any cup with a flaw outside the dead zone, the profile never reverses the direction of the first suggestion.
6. **Only reachable goals.** The user cannot set a goal the app has no lever for, or the app says so. In particular "more acidity and more sweetness" together.
7. **Rating cost is zero.** Same number of controls and required taps on the rating screen as HEAD; the score and save button are no more than one text line lower at 320 and 393 px.
8. **Setup cost.** At most one tap for a new coffee and none for an existing one. "Natural", "Fully washed", "Washed", "שטוף" and free text such as "Washed / Natural" are each recognised correctly or left empty, never guessed.
9. **Backup.** An old backup restores unchanged. A new one opens in HEAD (`SCHEMA` stays 1). Junk in the field is dropped and the rest is restored.
10. **Honest and legible.** Every value not chosen by the user carries הערכה, and every factual claim has a link that supports that direction. If there is a polygon: all labels fit at 320 px in RTL, target and cup differ by more than colour, it has a text equivalent, and it shows something the existing bars do not.

Any design that passes 1 to 10 gets my support, including one larger than mine.
