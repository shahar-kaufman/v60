# Flavour profile per coffee: work in progress

Not part of the app. Remove this folder before merging to `main`.

- `BRIEF.md`: the request. `PROPOSAL.md`: the design. `CRITIC-1.md`: the case against, with ten acceptance tests.
- `prototype.patch`: the designer's prototype, against commit 0dc2c0c.
- `integration-unfinished.patch`: the start of the real integration, against commit 8036652. Untested.
- `cases.mjs`, `sim.mjs`, `check.mjs`: scripts behind the numbers; they expect the prototype in `app/` beside them.

Decided: a diamond (acidity, sweetness, body, bitterness) on the coffee details screen; the estimated shape is labelled הערכה and changes no recipe; only a goal the owner sets does; no extra tap in the rating; `FLAGS.lead` is not shipped.

Next: run the ten tests on the prototype, decide whether only one goal can be set at a time, finish the integration, recognise "Fully washed" as שטוף everywhere, drop junk fields on restore, add the goal to the summary, test, show screenshots, publish after approval.
