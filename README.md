# BlameFrame

[![Test Blood and Chromium](https://github.com/aidandaly24/BlameFrame/actions/workflows/test.yml/badge.svg)](https://github.com/aidandaly24/BlameFrame/actions/workflows/test.yml)

**Git blame for screenshots.** The last change to a pixel can be a perfectly harmless repaint. BlameFrame lets you check when a missing label disappeared and test which change brings it back.

[Download the offline example](https://github.com/aidandaly24/BlameFrame/raw/refs/heads/main/examples/BlameFrame.html) · [Blood engine](engine/src) · [Reproduce the demo](#build-from-source)

![The €68 fare is visible again with just the layout change reversed. The later blue paint remains.](examples/preview.png)

## Find the missing €68

Save [BlameFrame.html](examples/BlameFrame.html) and open it in a modern browser. The screenshots, patches, replay captures and compiled Blood engine travel inside that file.

1. Click the blue fill near the **left edge** of the booking button. The pixel last changed in **r5**.
2. Select **Fare**, or go back to **r3** and click the price. It disappeared in **r2**, returned in **r3** and vanished again in **r4**.
3. Choose **Undo r5**. The button turns green. The price is still missing.
4. Choose **Undo r4**. The price returns and the button stays blue.

Each button displays a separate screenshot captured after applying one inverse Git patch to the same latest revision. No code or Git commands run when you open the report.

## Bring your own screenshots

Choose **Open PNGs** and select 2–32 images with the same dimensions. Name them in chronological order, for example `1.png`, `2.png`, `10.png`. Click a point to see the latest recorded color change and its neighboring images. Use the left and right arrow keys to move through the sequence. Files stay in the current browser tab.

A PNG sequence can show a pixel change. Identifying a missing element requires more evidence. The included checkout records stable target IDs, their bounds, an unobstructed reference and revision ancestry. Arbitrary repositories and user-supplied screenshots do not get automatic cause detection.

## Build from source

Use Git, Node 24.12+, [Blood 0.0.23](https://github.com/anomalyco/blood/releases/tag/v0.0.23), Clang and the WebAssembly linker. On Ubuntu 24.04 the [CI workflow](.github/workflows/test.yml) uses Clang 19 and LLD 19.

```sh
npm install
npx playwright install chromium
npm run build
npm test
npm run test:browser
npm run demo
```

With versioned Linux binaries, set `BLOOD_CC=clang-19` and `BLOOD_WASM_LD=wasm-ld-19` in your environment. If Chromium lacks shared libraries, use `npx playwright install --with-deps chromium`. Open `out/index.html`. To refresh the checked-in example and README image, run `npm run snapshot`. The generated fixture lives in a temporary Git repository and is removed after capture.

## How the comparison works

- [Blood](engine/src/history.blood) scans an ordered path once. It separates the first failure, the current incident, recoveries and the last pixel edit. A missing render preserves its position in the sequence. A gap can hide a fix, so the report shows a range when a boundary is uncertain.
- [Text coverage](engine/src/ink.blood) compares four aligned RGBA crops with the text and the suspected cover independently switched on and off. A full match passes, complete loss of the reference ink fails, and partial or ambiguous results stay unknown.
- [Playwright](capture.mjs) renders a static HTML ticket in Chromium at 560 × 360. [Git](fixture.mjs) supplies the actual patches. The [offline viewer](viewer.html) calls the same freestanding WebAssembly module through a small [JavaScript bridge](bridge.mjs).
- [Tests](history.test.mjs) check every nonempty sequence of up to eight pass, fail or unknown observations against all ways to fill the gaps, plus 512 randomized cases up to 256 revisions. [Browser tests](browser.test.mjs) cover clipping, a transparent overlay, moving text, a hidden edit, a capture gap, local import, and both replays. TypeScript is the independent reference used in tests.

## Limits

The fixture has one known potential obstruction and static text on a flat background. Matching all expected pixels does not establish readability for low-contrast text. The comparison assumes consistent rendering conditions and a linear revision path. A single screenshot cannot reveal its history.
