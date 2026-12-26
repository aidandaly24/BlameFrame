# A coding agent found all three

**Kill the standalone bug-finder pitch.** Keep the small regression-test generator. A blind coding agent using stock Playwright found the same three problems and flagged none of the fixed pages. A plain `getByText(...).isVisible()` returned true on every broken reproduction. The gap is between a visibility check and an actual layout audit. The experiment gives no reason to claim a discovery advantage over a competent agent.

![Three separate captures showing a sign move between lines as the viewport narrows by a single pixel and stay in place after the fix](evidence/captures/one-pixel.gif)

[Six screenshots](evidence/captures/comparison.png) · [Raw summary](evidence/summary.json) · [Recorded run](https://github.com/aidandaly24/BlameFrame/actions/runs/51990191656) · [Full CI artifact, 14-day retention](https://github.com/aidandaly24/BlameFrame/actions/runs/51990191656/artifacts/17927319350)

December 26, 2026 · GitHub Actions Ubuntu 24.04 · Node 24.22.3 · Playwright 1.66.1 · Chromium 161.0.8219.4 · [Source at capture](https://github.com/aidandaly24/BlameFrame/tree/556e7ab74a499f0fbdb8f48c225119890d48ac8f/numbers). The CLI uses no model or metered testing service.

## What happened

| Reduced case | Stock signal on broken grid | BlameFrame reproduction | Fixed controls | Seconds, stock / probe, broken + fixed |
| --- | --- | --- | --- | --- |
| [Tally](evidence/N7/probe/evidence.json) | 3/24 states had a multiline amount | −$100 split at 347 px, together at 348 px. Sign and digit tops were 60 px apart. | Both clean | 6.93 / 9.65 |
| [Expensify](evidence/W9/probe/evidence.json) | 6/24 states exceeded both rows’ ellipsis boundaries | $10,000,000.00 needed 104.28 px in 96 px. The last digit had 0 of 71 measured pixels. $9,999,999.00 fit. | Both clean | 5.99 / 11.86 |
| [stackTest](evidence/L2/probe/evidence.json) | 24/24 states had button hits over the price | ₹12.00 at 1200 px. Removing the hit-tested button restored 181 pixels in the measured character boxes. No passing state in the supplied grid. | Both clean | 6.23 / 5.98 |

Each method ran 144 grid states. Stock took **19.155 s** and BlameFrame **27.486 s** summed across all six timed calls. The latter did extra searches and wrote tests. These are single-run costs for different outputs. The two programs completed their grids with no errors or unknowns in this run.

BlameFrame emitted four crops and four tests for three defects. Both report rows have the same amount and therefore generate the same test twice. Each generated test failed for the expected visual reason before the fix and passed unchanged against its fixed URL. The branch now reuses one generated test for identical amounts in the same state while retaining both crops. The stock agent returned diagnostics, saved screenshots and suggested assertions. Its module did not generate standalone tests.

| Reproduction | Browser crop | Generated test |
| --- | --- | --- |
| Isolated sign | [Before](evidence/captures/home-broken.png) · [After](evidence/captures/home-fixed.png) | [Run the sign check](evidence/N7/probe/failure-1.test.mjs) |
| Lost digits | [Before](evidence/captures/report-broken.png) · [After](evidence/captures/report-fixed.png) | [Run the report check](evidence/W9/probe/failure-1.test.mjs) |
| Covered price | [Before](evidence/captures/store-broken.png) · [After](evidence/captures/store-fixed.png) | [Run the price check](evidence/L2/probe/failure-1.test.mjs) |

The figure and GIF use a second Chromium capture at 2× resolution for display. Each evidence folder also contains the 1× crop from the actual run. The loop holds the three observed states for 1.8, 2.6 and 2.2 seconds. No frame interpolation.

### A narrower reason to keep the code

After seeing how the baseline worked, I constructed an opaque, click-through layer over €120. The frozen stock script returned no finding. BlameFrame recovered all 591 measured character pixels by removing the layer. This is a deliberately chosen [stress test](check.mjs), **outside the score**. A stock script could also temporarily enable pointer events. BlameFrame dismissed a fully transparent hit and returned unknown for an opacity change and a separate sign node. The merchant column offset test is an explicit miss.

### Changes during development

- The [first run](https://github.com/aidandaly24/BlameFrame/actions/runs/51989298429) used a substitute serif font. The baseline already identified all three mechanisms. The first pixel checks were inconclusive on some captures.
- With Newsreader, [one full run](https://github.com/aidandaly24/BlameFrame/actions/runs/51989580051) rejected the cart because nine color channels changed on restoration. Peak drift measured on the [rerun](https://github.com/aidandaly24/BlameFrame/actions/runs/51989851249) was one level. Stability now uses the same 24-level threshold as the text mask and credits ink visible in either original or restored capture.
- The original 16 px side padding gave a 339/340 px transition. Checking the upstream layout corrected it to 20 px per side. Both methods reran unchanged with those gutters. The reported 347/348 boundary belongs to this final reduction and browser.

## What the comparison answers

Can a coding agent discover an untold *failure mechanism* when asked to check monetary amounts? On these examples, yes. Both methods received repeatable interactions and a matrix of plausible inputs. Neither had to work out which business flow mattered or how to populate an account. A pass here says little about running an unprompted whole-site review.

### Protocol

- A fresh agent with no project history received an interface for six anonymous views, some healthy. It was asked to find visual defects affecting monetary amounts. It knew the state object shape, approximate grid size and time cap. It did not get links, target selectors, expected symptoms, case counts by label, fixed pairs, or triggering values and widths when writing its script. Its [unmodified module](stock.mjs) was frozen at Git blob `ea76bd0adc8eb2d4eb9e0974d499008634b09ec0`. It uses Playwright and Node built-ins. Git was available but these reductions have no authentic application history to bisect.
- The agent's script got the same shuffled state objects at runtime as the probe. It used DOM ranges, bounding boxes, scroll metrics, hit testing and screenshots. The agent interpreted measurements from the first run before learning labels. It identified the isolated sign, the button over the price and two clipped amounts. It grouped two extra same-node overlap warnings with the ellipsis. The same frozen code ran on the final reductions.
- Each method got 30 seconds of wall time per view, sequentially, on the same standard GitHub Actions runner. Both used a fresh context per state, device scale 1, 800 px height, matching locale and reduced motion. Stock ran first on each view. Its time includes measurements and selected screenshots. BlameFrame's includes search, reduction, pixel checks, crops and writing tests. Launch, dependency setup, replaying tests, grading and preparing the comparison image are outside both timers.
- This compares runtime of two authored programs. It is **not** an equal end-to-end agent contest. The prototype author knew the bugs, curated the input domains and iterated after seeing results. The blind agent had one coding pass and one interpretation pass. No equal thinking budgets, interactive agent loops, multi-run statistics or independent holdout apps. A three-case tie cannot establish equivalence or an adoption case.
- A hit requires the correct visible symptom on the affected amount. Two identically clipped rows in the same report count as one bug. A warning on a fixed view counts against that method. Missing measurements do not count as a healthy control. The control only repairs the specified issue in the tested range.

### Source checks

All three are original, reduced HTML/CSS reproductions. No production or customer accounts were used. The surrounding copy and visual design are simplified. Browser locale, sample data and markup are experiment inputs. Measurements belong to these pages, not the upstream products.

1. [Tally #500](https://github.com/kwilson21/tally/issues/500), [PR #566](https://github.com/kwilson21/tally/pull/566). Whole dollars, U+2212, a 112 px drawing, a 24 px gap, 20 px gutters from the [layout](https://github.com/kwilson21/tally/blob/bdbd586389696c0300f79129ff1f88845b78a1f2/src/views/layout.tsx), 60 px Newsreader at weight 600 with tight tracking. The [font](https://github.com/kwilson21/tally/blob/bdbd586389696c0300f79129ff1f88845b78a1f2/public/fonts/newsreader-latin-wght-normal.woff2) matches the original Git blob. The fixed span stays together and the drawing moves out of the row on narrow screens. Both reported US breakpoints are regression checks. This is about the sign, not general horizontal overflow.
2. [Expensify #61078](https://github.com/Expensify/App/issues/61078), [PR #61445](https://github.com/Expensify/App/pull/61445). Two report rows, right-aligned currency and single-line ellipsis. The amount column starts at 96 px. The fix uses 130 px for long amounts, based on length in minor units. The app's data flow is reduced to one repeated amount. [#64758](https://github.com/Expensify/App/issues/64758) and [#64770](https://github.com/Expensify/App/pull/64770) concern inconsistent date width and column alignment after the earlier fix. A separate negative test offsets the merchant cells by 38 px with both amounts readable. The scanner misses this as expected. That offset is a constructed test value.
3. [stackTest #23](https://github.com/MonDev45/stackTest/pull/23), [original stylesheet](https://github.com/MonDev45/stackTest/blob/b03f52a413b04a63a5e13400f8b60298304a6971/static/style.css). A flex column, 23 px pricing row with 8 px bottom margin and a full-width form pulled up 20 px. The button paints over the price. Removing the negative margin restores the text. The detector never receives a button selector.

### What the evidence means

[measure.mjs](measure.mjs) finds single-node currency tokens in the visible main document, measures character ranges, and samples the hit stack with click-through layers temporarily included. A separate glyph check hides the target's text fill, restores it and compares the effect of hiding the candidate obstruction or releasing the clipping edge. The probe restores inline styles and checks that the target stayed put. Only a sign and a digit painted on separate lines, or a measurable loss of at least four pixels and 20% of a character's reference mask, qualifies. A pixel must differ by at least 24 in an RGB channel. This tests a change in rendered ink within character boxes. It is not OCR or proof of human interpretation.

[scan.mjs](scan.mjs) groups by symptom and DOM path, prioritizes the first configured locale with a failure, then minimizes absolute value and searches toward wider viewports. It searches whole units within the observed magnitude range and single CSS pixels toward a passing neighbor. It verifies the selected reproduction in a fresh page. A boundary is local to that search. Responsive layouts can have several disconnected failing intervals. A different failure at the same path can be missed. Only sampled inputs were searched. A price covered at every input has no known healthy neighbor.

Scope is horizontal text in the main viewport. Bare amounts require a selector. CSS-generated content, cross-node runs, frames, shadow roots, inputs, canvas, low contrast, glyph recognition and interactions outside the supplied flow are not generally covered. A separately adjacent sign, unsupported style, changing crop, missing target, or insufficient restored ink can yield unknown. A transparent hit can be dismissed. A clear result only describes these checks.

## What already exists

These are documentation checks on December 26, 2026. Only the stock agent and this branch were executed in the comparison.

| Tool | Existing capability | Implication |
| --- | --- | --- |
| [Squint](https://github.com/sh4wty1/squint-mcp) | Cross-checks geometry and paint, including text clipping and coverage, without a baseline. | A generic overlap report is already available. |
| [OnScreenOnly](https://github.com/sungeuns/onscreenonly) | Its reader can hide text and compare the resulting pixels for visibility. | Text suppression is prior art. |
| [layout-inspector](https://github.com/Rixmerz/layout-inspector-mcp) and [Playwright layout inspector](https://github.com/spelech/playwright-layout-inspector) | Hit testing, truncation, collisions and viewport audits. | Many candidates are cheap to find with geometry alone. |
| [PixelBisect](https://github.com/anasm266/pixelbisect/tree/6fbe19634e4144ac12e1cbe70283d587f5d97905) | Replays known Git endpoints for a selector and finds the first visual change. | Useful after a reproduction exists. Irrelevant to discovery on these pages. |

The only part worth retaining is the path from an ordinary test flow to a small counterexample and a regression test. A team with existing Playwright coverage could use that as a helper. Before investing further, give it unseen flows with no hand-selected input values, count false alarms on intentional elision and check whether maintainers keep the generated tests. If that fails, archive it.
