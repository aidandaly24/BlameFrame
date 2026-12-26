# BlameFrame

**Branch experiment** · [Find unreadable amounts with Playwright](numbers/) · [See the blind comparison](numbers/RESULTS.md) · [One-pixel replay](numbers/evidence/captures/one-pixel.gif)

[![Test Blood and Chromium](https://github.com/aidandaly24/Rebreak/actions/workflows/test.yml/badge.svg)](https://github.com/aidandaly24/Rebreak/actions/workflows/test.yml)

**Git blame for screenshots.** Click something that used to be visible, find out when it disappeared, then check which change brings it back.

[Open the interactive demo](https://blameframe.aidan-daly.com/) · [Blood engine](engine/src) · [Reproduce the demo](#build-from-source)

[![A working train checkout beside a broken one. A blue button covers the €68 fare.](examples/preview.png)](https://blameframe.aidan-daly.com/)

## Find the missing €68

The two train tickets are screenshots from a sample checkout. BlameFrame is the inspector around them. Press **Play demo** for a 12-second walkthrough or try the investigation yourself.

1. Click inside the dashed square on the blue button. The pixel last changed in **commit 05**.
2. Click **€68** in the working screenshot. The fare disappeared in **04**. **View patch** shows why the button grew across it.
3. Choose **Undo 05 · Color**. The button turns green. The price is still missing.
4. Choose **Undo 04 · Layout**. The price returns and the button stays blue.

**View evidence** also shows an earlier break in 02 that was fixed in 03. A first failure and the cause of today's missing price can be different commits.

The example uses a temporary Git repository with six commits. Playwright captures the checkout at each revision, then captures the latest revision twice more, reversing one patch at a time. The buttons display those precomputed renders. The browser runs the Blood comparison engine locally and never changes your repository.

For offline use, download [BlameFrame.html](examples/BlameFrame.html) with GitHub's download button and open the saved file in your browser. The screenshots, patches, replay captures and compiled engine are embedded.

## Bring your own screenshots

Choose **Open PNGs** and select 2–32 images with the same dimensions. Name them in chronological order, for example `1.png`, `2.png`, `10.png`. Click a point to see the latest recorded color change and its neighboring images. Use the left and right arrow keys to move through the sequence. Files stay in the current browser tab.

A PNG sequence can show a pixel change. Identifying a missing element requires more evidence. The included checkout records stable target IDs, their bounds, an unobstructed reference and revision ancestry. Arbitrary repositories and user-supplied screenshots do not get automatic cause detection.

## Build from source

Use Git, Node 24.12+, [Blood 0.0.23](https://github.com/anomalyco/blood/releases/tag/v0.0.23), Clang and the WebAssembly linker. On Ubuntu 24.04 the [CI workflow](.github/workflows/test.yml) uses Clang 19 and LLD 19.

```sh
npm install
npx playwright install chromium
npm run build
npm run legacy:test
npm run test:browser
npm run legacy:demo
```

With versioned Linux binaries, set `BLOOD_CC=clang-19` and `BLOOD_WASM_LD=wasm-ld-19` in your environment. If Chromium lacks shared libraries, use `npx playwright install --with-deps chromium`. Open `out/index.html`. To refresh the checked-in example and README image, run `npm run snapshot`. The generated fixture lives in a temporary Git repository and is removed after capture.

## Public playground

The Vercel project serves the checked-in example as `index.html` and the preview as `preview.png`. This is a static deployment. Git pushes do not automatically update it. After publishing, run `npm run test:live` to check the HTTPS response, complete walkthrough, mobile interaction and preview image. The same check runs when you start the GitHub workflow manually or include `[check-live]` in a pull request description.

## How the comparison works

- [Blood](engine/src/history.blood) scans an ordered path once. It separates the first failure, the current incident, recoveries and the last pixel edit. A missing render preserves its position in the sequence. A gap can hide a fix, so the report shows a range when a boundary is uncertain.
- [Text coverage](engine/src/ink.blood) compares four aligned RGBA crops with the text and the suspected cover independently switched on and off. A full match passes, complete loss of the reference ink fails, and partial or ambiguous results stay unknown.
- [Playwright](capture.mjs) renders a static HTML ticket in Chromium at 768 × 360. [Git](fixture.mjs) supplies the actual patches. The [offline viewer](viewer.html) calls the same freestanding WebAssembly module through a small [JavaScript bridge](bridge.mjs).
- [Tests](history.test.mjs) check every nonempty sequence of up to eight pass, fail or unknown observations against all ways to fill the gaps, plus 512 randomized cases up to 256 revisions. [Browser tests](browser.test.mjs) cover clipping, a transparent overlay, moving text, a hidden edit, a capture gap, local import, the mobile layout, and both replays. TypeScript is the independent reference used in tests.

## Limits

The fixture has one known potential obstruction and static text on a flat background. Matching all expected pixels does not establish readability for low-contrast text. The comparison assumes consistent rendering conditions and a linear revision path. A single screenshot cannot reveal its history.
