# BlameFrame · Can you read the amount?

A small Playwright probe for currency in web pages. It looks for a sign stranded on another line, digits under another element, and amounts clipped by overflow or an ellipsis. Give it a URL or an interaction. It searches the rendered page for currency symbols and digits. No expected screenshot, price selector, cover selector, Git history, service or model required.

![Three pairs of Chromium screenshots with the same underlying amounts](evidence/captures/comparison.png)

[Experiment and limitations](RESULTS.md) · [Raw measurements](evidence/summary.json) · [Implementation](measure.mjs)

## Run from the repository root

Use Node 24.12+ and the pinned dependencies from the root package. The numbers probe uses Playwright and pngjs. The original train checkout and its Blood history engine remain separate.

```sh
npm install --ignore-scripts
npx playwright install chromium
node numbers/cli.mjs --url https://example.invalid/home --flow numbers/cases.mjs \
  --widths 320,390,430 --locales en-US,de-DE --values=42,-999,9999,-9999
node --test out/probe/failure-1.test.mjs
BF_URL='https://example.invalid/home?fixed' node --test out/probe/failure-1.test.mjs
```

The example renders a document entirely in Chromium and clicks Open. The first scan and first test should exit 1. The second test should pass. The same test works against an in-place code fix with no URL override. Keep the generated test in its output directory so its relative imports resolve.

### Your page

```sh
node numbers/cli.mjs --url 'http://localhost:3000/receipt?total={value}&lang={locale}' \
  --widths 320,375,430,1280 --locales en-US,de-DE --values=-123,45,98765432 --out out/receipt
```

The default flow visits the page in a fresh Chromium context for each state. A plain URL without a value placeholder varies width and browser locale only. The app decides how to use those inputs. The scanner never rewrites a number in the DOM to manufacture a failure. Provide a test fixture or a trusted module when the app requires interaction. For example, save the following as `receipt.mjs` and add `--flow receipt.mjs`.

```js
export default async function setup(page, { url, value, locale, width }) {
  await page.goto(url)
  await page.getByLabel('Invoice total').fill(String(value))
  await page.getByRole('button', {name: 'Preview'}).click()
  await page.getByRole('heading', {name: 'Receipt'}).waitFor()
}
```

Use a disposable, repeatable preview. Each reduction runs the entire flow again, including any side effects. Use `--no-shrink` when only the supplied inputs are valid. Add `--selector '.balance'` to opt into plain numbers in a subtree. `--height` defaults to 800 CSS px.

## Read the output

- Exit 0 means the supported checks found no defect. Exit 1 means at least one verified failure. Exit 2 means indeterminate with no verified failure. Inspect `unknown` even on a failing run.
- `evidence.json` records the sampled states, candidates, geometry, reduction trace, the comparison with and without the text, and unresolved cases. Candidate counts are screening results. Only the selected reproductions undergo pixel verification.
- Each finding includes the original crop and a generated Node test using Playwright. The test checks the count of the exact formatted token, then checks every matching occurrence. Changed copy or an absent amount needs review. A test fails closed on uncertainty.
- Crops, test inputs, URL strings and selector paths can contain sensitive information. Use synthetic data and keep those files private.

## Reproduce the comparison

```sh
node numbers/bench.mjs
node numbers/check.mjs
node numbers/captures.mjs
# Optional GIF export, separate from scanning
npm install --ignore-scripts --no-save gifenc@1.0.3
node numbers/loop.mjs
```

The [MIT license](LICENSE) applies to the new code in this directory. The benchmark uses [Newsreader](font/LICENSE-Newsreader.txt) under the SIL Open Font License. No other project is relicensed.
