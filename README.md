# Coffee Time

A Hebrew (RTL) iPhone web app for V60 coffee. It gives a recipe, guides the brew with a timer, asks how the cup tasted and changes one thing at a time until it is right. No server, no accounts: everything is stored on the phone.

## Publish on GitHub Pages

1. Merge the working branch into `main`.
2. On GitHub, open the repository's **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**.
4. After a minute or two the page shows the address: `https://<user>.github.io/v60/`.

## Install on an iPhone

1. Open the address in **Safari**.
2. Tap **Share**, then **Add to Home Screen**, then **Add**.
3. From then on open it only from the icon. The icon and Safari keep separate data.

Deleting the icon can delete the data, so export a backup now and then (gear → גיבוי, or the reminder on the first screen). Keeping the screen awake in an installed app needs iOS 18.4 or later.

## New coffee

- The three lines on a coffee open everything known about it; the pencil there opens the form, the archive and deletion. Archived coffees are listed in the settings.
- Typing the name of a saved coffee asks whether it is a new bag. A new bag keeps the recipe and the history and starts counting cups again.
- "מילוי מצילום של השקית" copies a request to paste into Claude with a photo of the bag, and fills the empty fields from the copied answer. The app itself sends nothing, and nothing is saved until you tap שמירה.

## Flavour profile

- The coffee details show a diamond of acidity, sweetness, body and bitterness: the target, and the last rated cup on top of it. The shape is an estimate from the roast and natural processing, and changes no recipe.
- "שינוי היעד" asks for more or less of one taste. That does change the next suggestion, one variable at a time. "המתכון שלי" is kept, and one tap goes back to it.
- Ratings stay relative: every cup remembers the goal it was rated for. When the goal changes, older cups count as 3 points further from it (an assumption, so confidence is at most medium). Saved ratings and scores are never rewritten, and a flaw that was really tasted is fixed first.
- Simulated drinkers reached a slightly different cup in fewer brews with a goal (about 1.5 fewer if the app's rules hold, under 1 in a stricter model). "More sweetness" gained nothing. These are assumptions, not measurements.

## Release a change

```
npm test          # logic tests
npm run build     # updates the version in sw.js; the tests fail if this was forgotten
```

Push to `main`. The app shows "יש גרסה חדשה" the next time it is opened, and updates when you tap it. Data is not affected.

`npm run serve` runs the app at http://localhost:8060/v60/. `npm run e2e` runs the iPhone-size browser checks and needs Playwright with Chromium.

## How the suggestions work

- Sliders run from -10 to +10. Up to 2 either way counts as "just right".
- Compared with the previous recipe, a taste change under 3 points or a score change under 1 is noise. The app then asks for a repeat before changing anything.
- Brews of the same recipe are averaged. Only brews with the same grinder, paper and roughly the same dose are compared.
- If one thing improved and another got worse, the score decides after a repeat.
- If a change went from one side to the other (too sour before, flat or bitter after), it went too far. That is a large effect, not noise. The next suggestion is a value between the two, or a different variable if the grinder has no setting between them.
- If a change made the cup worse, the next suggestion starts from the best recipe so far and changes a different variable. "Best" is the highest average score.
- If a repeat shows that a change made no clear difference, the next suggestion starts from whichever of the two scored higher (a tie: the newer) and changes a different variable.
- A recipe that was already brewed is never suggested again as a new change.
- A finish time before the last pour, or more than about twice the target, means "finish" was pressed by mistake or forgotten. It is not used; the rating screen says so and takes the real time. A clogged brew still counts as slow.
- A score of 8 or more with everything "just right" is saved as "המתכון שלי" with the exact pour times that were brewed, and suggestions stop until you ask.
- If the last two cups of "המתכון שלי" both score at least 1.5 below the saved score with the same flaw, the first screen says so and offers a change. It then looks only at the cups since the decline.
- "משהו השתבש, בלי דירוג" on the rating screen keeps a spoiled brew in the history without using it.
- If the last two recipes saved for other coffees were both stronger, or both weaker, than the usual ratio, a new coffee starts one step that way.

| Diagnosis | First change |
|---|---|
| Under-extracted | Finer grind; hotter water if the brew was already slow |
| Over-extracted | Coarser grind; cooler water if the brew was fast or the bitterness is roasty |
| Uneven | Fewer pours; longer bloom if the beans are still resting |
| Balanced but lacking sweetness | Smaller first pour after the bloom, larger second, same total water |
| Too weak / too strong | Less / more water for the same coffee; then grind, then further with the water |
| Flat | Cooler water |

The starting recipes, filter flow and thresholds are rules of thumb, not measured standards.

## Grinder sources

"Maker" means the range was read in the linked document. "Maker (start point)" means the maker gives a single V60 setting and the range around it is an estimate. "Estimate" is shown in the app as הערכה. Every value can be corrected in the app.

| Grinder | V60 range | Usual change | Basis | Source |
|---|---|---|---|---|
| Comandante C40 | 18–35 clicks | 2 | Maker | [1](https://comandantegrinder.com/pages/faq) |
| Comandante C40 + Red Clix | 36–70 clicks | 3 | Estimate | [1](https://comandantegrinder.com/pages/faq) |
| Timemore C2 / C2 Max | 18–24 clicks | 1 | Maker | [1](https://cdn.shopify.com/s/files/1/0406/3343/4269/files/Timemore_C2_C3_Bedienungsanleitung.pdf) |
| Timemore C3 / C3 Max | 13–16 clicks | 1 | Maker | [1](https://cdn.shopify.com/s/files/1/0406/3343/4269/files/Timemore_C2_C3_Bedienungsanleitung.pdf) |
| Timemore Chestnut X | 13.0–16.0 clicks | 0.5 | Maker | [1](https://cdn.shopify.com/s/files/1/0642/9153/7138/files/Manual-Chestnut_X_20220425-2.pdf) |
| 1Zpresso Q / Q2 / Q Air | 54–96 clicks | 2 | Maker | [1](https://1zpresso.coffee/wp-content/uploads/2026/04/grind-setting_q_en_20260423.jpg) [2](https://1zpresso.coffee/grindsetting) |
| 1Zpresso JX | 66–90 clicks | 2 | Maker | [1](https://1zpresso.coffee/wp-content/uploads/2020/09/JX-Grind-Setting-Reference-20200909.jpg) [2](https://1zpresso.coffee/grindsetting) |
| 1Zpresso JX-Pro | 128–176 clicks | 4 | Maker | [1](https://1zpresso.coffee/wp-content/uploads/2020/09/JX-Pro-Grind-Setting-Reference-20200909.jpg) [2](https://1zpresso.coffee/grindsetting) |
| 1Zpresso J-Max | 240–300 clicks | 5 | Maker | [1](https://1zpresso.coffee/wp-content/uploads/2022/07/J-Max-Grind-setting-reference-20220721.jpg) [2](https://1zpresso.coffee/grindsetting) |
| 1Zpresso J-Ultra | 270–330 clicks | 6 | Maker | [1](https://1zpresso.coffee/wp-content/uploads/2023/11/J-Ultra-Grind-setting-reference-20231103-en.jpg) [2](https://1zpresso.coffee/grindsetting) |
| 1Zpresso K-Max / K-Plus / K-Pro | 8.0–9.0 | 0.2 | Maker | [1](https://1zpresso.coffee/wp-content/uploads/2022/04/K-series-Grind-Setting-Reference-211129.jpg) [2](https://1zpresso.coffee/grindsetting) |
| 1Zpresso K-Ultra | 8.0–9.0 | 0.2 | Maker | [1](https://1zpresso.coffee/wp-content/uploads/2022/10/Kultra-Grind-Setting-Reference-20221031.jpg) [2](https://1zpresso.coffee/grindsetting) |
| 1Zpresso X-Pro / X-Ultra | 120–160 clicks | 4 | Maker | [1](https://1zpresso.coffee/wp-content/uploads/2023/08/X-Ultra-Grind-setting-reference-20230802.jpg) [2](https://1zpresso.coffee/grindsetting) |
| 1Zpresso ZP6 Special | 4.0–5.0 | 0.2 | Maker | [1](https://1zpresso.coffee/wp-content/uploads/2022/10/ZP6-special-Grind-Setting-Reference-20221031.jpg) [2](https://1zpresso.coffee/grindsetting) |
| KINGrinder K4 / K6 | 60–100 clicks | 3 | Estimate | [1](https://cdn.shopify.com/s/files/1/0294/5679/3675/files/Kingrinder_Manual_-_Exterior_Adjustment_-_V3.pdf) |
| KINGrinder K0 / K1 / K2 / K3 / K5 | 60–90 clicks | 3 | Estimate | [1](https://cdn.shopify.com/s/files/1/0294/5679/3675/files/Kingrinder_Manual_-_Interior_Adjustment_-_V2.pdf) |
| KINGrinder P1 / P2 | 30–50 clicks | 2 | Estimate | – |
| Hario Skerton Pro / Mini Slim Pro | 3–7 clicks | 1 | Estimate | [1](https://cdn.shopify.com/s/files/1/0530/5145/7703/files/Hario_Grinder_Side_by_Side_Comparison_Cheat_Sheet.pdf) |
| Baratza Encore | 13–17 | 1 | Maker (start point) | [1](https://cdn.shopify.com/s/files/1/0197/6032/files/manual-encore-en-v4-3-120122.pdf) [2](https://cdn.shopify.com/s/files/1/1656/1527/files/Encore-Manual.pdf) |
| Baratza Encore ESP | 22–28 | 1 | Maker (start point) | [1](https://cdn.shopify.com/s/files/1/1656/1527/files/manual-encore-esp-v1-0-en.pdf) |
| Baratza Virtuoso+ | 12–18 | 1 | Maker (start point) | [1](https://cdn.shopify.com/s/files/1/0197/6032/files/manual-virtuosoplus-en-v1-6.pdf) |
| Niche Zero | 35–45 | 2 | Maker | [1](https://www.nichecoffee.co.uk/blogs/exploring-coffee/the-ultimate-grind-size-guide-for-niche-grinders) |
| Niche Duo | 30–45 | 3 | Maker | [1](https://www.nichecoffee.co.uk/blogs/exploring-coffee/the-ultimate-grind-size-guide-for-niche-grinders) |
| DF64 / Turin DF64 | 50–80 | 5 | Maker | [1](https://cdn.shopify.com/s/files/1/0774/3632/2009/files/1_DF64_Grind_Size_US.pdf) |
| Fellow Ode Gen 2 | 4–7 | 1 detent | Estimate | – |
| Fellow Opus | 5.00–8.00 | 0.25 | Estimate | – |
| Breville / Sage Smart Grinder Pro | 38–50 | 2 | Estimate | [1](https://cdn.shopify.com/s/files/1/0487/2015/0691/files/Breville_ANZ-128875062-BCG820_ANZ_IB_B23_LR.pdf) |
| Wilfa Uniform | 20–28 | 1 | Estimate | – |
| OXO Brew Conical Burr | 6.0–10.0 | 0.5 | Estimate | – |
