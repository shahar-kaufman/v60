# Brief: flavour profile per coffee

App: Hebrew RTL offline PWA for iPhone that improves V60 brews from cup to cup. Vanilla JS, no build step, no dependencies, strict CSP, no server.
Code: /home/user/v60 (READ ONLY for you; another person is editing it now). To experiment, copy it: `git -C /home/user/v60 archive HEAD | tar -x -C <your own new folder under /tmp/claude-0/s/077253964978/scratchpad/profile/>`.
Read first: js/core/engine.js (diagnose, options, updateLock, isPerfect), js/core/recipe.js, js/core/explain.js, js/core/bag.js, js/app.js (brewScreen, tasteScreen, brewDetail, coffeeScreen), js/ui.js, css/app.css.

## The owner's request (translated)
"There should be a way to bring a flavour pentagon (or any polygon) into the app. A different coffee should have a different flavour profile, and the goal is to dial in to that profile. I want the feature agents to work out how to bring it in so that it does the job at a high level and does not complicate the app too much. They are allowed to fail and say they did not manage, as long as they give an alternative."

## Facts that shape the answer
- Rating has five sliders, -10..+10, for acidity, bitterness, sweetness, body, dryness. They are RELATIVE: 0 = "just right", with "too little" / "too much" at the ends. Plus an overall score 1..10. So "just right" already means "as this coffee should be", but the app never says what that is, and a natural Ethiopian and a dark Brazilian are judged by the same rules.
- The owner's coffees now: Ethiopia Guji Shakiso Natural (filter roast), a specialty Ethiopian blend, Rwanda Nyakibanda Red Bourbon fully washed. Roast level and tasting notes are not printed on the bags.
- The owner is a home user, not a trained cupper. Usually brews in the morning, one-handed.

## Hard rules from the owner
- Rating stays about 30 seconds, one-handed. One variable changes at a time, with an explanation and a confidence level.
- Suggest nothing the app cannot support honestly: an estimate is labelled as one (הערכה).
- Clean design, big buttons, as little "AI slop" as possible: no decoration that carries no information. Dark theme, existing colours only.
- Offline, IndexedDB; existing data and old backups must keep working. New fields are optional.
- App text in Hebrew: short, factual, gender-neutral.
- Settings contains only grinder, papers, My Coffees and backup.
- Nothing may be made up: check factual claims about how origin/process/roast shape taste and how brewing moves each axis against sources, and list them.

## Questions the design must answer
1. Which axes, and why these? (Same as the sliders or not? "Dryness" is a flaw, not a flavour goal.)
2. Where does a coffee's target profile come from, with almost no work: process + roast + origin? The bag's notes? The owner's best cup? Editing by hand?
3. What does the target CHANGE? It must change something real (diagnosis, first recipe, advice, or what "just right" means while rating), otherwise it is decoration. Show concrete cases where the same rating on two coffees leads to a different and better suggestion, and prove it by simulation or by running the engine.
4. Where is the polygon drawn, how does it look at 320 and 393 px wide, in RTL, and can it be read in two seconds? Target against the last/best cup?
5. How is it kept from adding steps to the rating?
6. What happens to existing coffees and existing ratings?
7. What is the smallest version worth building, and what is the fallback if the full idea does not hold up?
