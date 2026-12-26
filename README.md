# Rebreak

**Turn a Playwright session into a regression test. Prove it catches the bug.**

Would your agent’s test still pass if you reverted its fix? In this checkout, Undo brings back a $48 lamp, the total reads **$0.00**, and the visibility check passes.

Rebreak replays the session against both builds, removes unnecessary steps, and writes a regular Playwright test. You can keep the test even if you remove Rebreak.

[![Checkout demo. Undo brings back the lamp at the wrong price. Rebreak cuts ten actions down to three and checks the total.](rebreak/showcase/rebreak.gif)](rebreak/showcase/rebreak.mp4)

[Generated test](rebreak/showcase/regression.spec.ts) · [Recording](rebreak/showcase/session.ts) · [Run evidence](rebreak/showcase/evidence.json) · [Desktop](rebreak/showcase/preview.png) · [Mobile](rebreak/showcase/mobile.png) · [Offline report](rebreak/showcase/report.html)

## Does the test catch the bug?

| Test | [Broken checkout](https://github.com/aidandaly24/Rebreak/commit/30f5cece53ad48a29c642e7fbe6264a12e8f59c5) | [Fixed checkout](https://github.com/aidandaly24/Rebreak/commit/d2e30f6ab7c1a929cda7160d76c3c5eb8e3225fa) |
| --- | --- | --- |
| [Original](rebreak/example/visibility.spec.ts) checks visibility | Passed twice | Passed twice |
| [Generated](rebreak/showcase/regression.spec.ts) checks for $48.00 | Failed twice, received $0.00 | Passed twice |

The checkout is a synthetic fixture. A [scripted driver](rebreak/example/record-checkout.mjs) uses Playwright CLI snapshots to click and fill controls. The recording has ten actions. Only opening the bag, removing the lamp and clicking Undo survived reduction. We supplied the expected price. Rebreak selected the single changed text field. This demonstrates the workflow on a controlled example. It doesn't measure how often an agent writes a weak test.

## Try the demo

Use Node 24.12+, Git and Chromium on Linux. Clone with history so the two example commits are available.

```sh
git clone --branch build/rebreak https://github.com/aidandaly24/Rebreak.git
cd Rebreak
npm ci
npx playwright install --with-deps chromium
npm run demo
```

Open the printed `report.html` to replay the reduction or copy the spec. Use `npm run rebreak:demo` to skip recording and replay the [saved example](rebreak/example/session.ts). Run `npm test` for the Rebreak suite. The [GitHub Actions job](.github/workflows/rebreak.yml) runs the exported spec again with [stock Playwright](rebreak/check-export.mjs), renders the offline report and makes a short film with Chromium and FFmpeg.

## Use it on a fix

Start in a project with `@playwright/test` and its Chromium build installed. Keep the clone above available and set `RB` to the absolute path of its `rebreak/cli.mjs`. This is a source checkout preview. There is no npm release.

Use disposable data. Every interaction may be repeated many times against **both** builds. Fresh browser contexts leave database state intact. The spec, Git revisions and start command must be trusted. Keep real accounts, payments and secrets out of recordings. Commands, page content, screenshots and test logs can contain sensitive values.

### 1. Use the existing actions

Save literal actions from one Playwright interaction in `session.ts`. Rebreak also accepts complete **Ran Playwright code** blocks from Playwright CLI or a single action-only Playwright test. The TypeScript parser accepts a small set of literal actions including navigation, click, fill, press, hover and select.

```ts
await page.goto('/')
await page.getByRole('button', { name: 'Remove' }).click()
await page.getByRole('button', { name: 'Undo' }).click()
```

To capture as you go, prefix Playwright CLI commands with `node "$RB" record session.ts --`. Use one new file per session. For example, with Chrome installed and an app already running, you can use the following commands.

```sh
node "$RB" record session.ts -- -s=cart open http://127.0.0.1:4173 --browser=chrome
node "$RB" record session.ts -- -s=cart snapshot
node "$RB" record session.ts -- -s=cart click '#remove'
node "$RB" record session.ts -- -s=cart click '#undo'
node "$RB" record session.ts -- -s=cart close
```

You can use the current snapshot's element refs instead of selectors. Inspection commands stay out of the recording. For bundled Chromium see the [demo driver](rebreak/example/record-checkout.mjs). The wrapper cannot see a different agent's private session. Run `node "$RB" init` inside a project to install opt-in [agent instructions](rebreak/SKILL.md) there.

### 2. Generate a test

```sh
node "$RB" make session.ts \
  --before http://127.0.0.1:4173 --after http://127.0.0.1:4174 \
  --expect '$48.00' --title 'Undo restores the cart total'
```

Add `--weak path/to/existing.spec.ts` to run the old test first. For a single test file with several tests, use `verify` separately with `--grep`. When both builds are committed you can replace the two URL flags with `--before-ref HEAD^ --after-ref HEAD --start 'node server.mjs'`. Rebreak creates temporary detached Git worktrees. Each start command must handle dependencies and serve the app in the foreground on `127.0.0.1:$PORT`.

| What to check | Extra options for make |
| --- | --- |
| Text at a specific locator | `--target 'page.getByTestId("total")' --expect '$48.00'` |
| Form value | `--check value --target 'page.getByLabel("Name")' --expect 'Ada'` |
| Wrapped number | `--check lines --target 'page.locator("main p")' --width 347 --expect 1` |
| Wait for UI readiness | `--ready 'page.getByRole("heading")'` |

Without a target, Rebreak looks for one differing visible text-only element with a unique shared `data-testid`. Without `--expect`, it proposes the fixed build's result. **Review the expectation against the actual requirement.** Two builds can differ for reasons unrelated to the fix.

### 3. Keep the test

Inspect `regression.spec.ts` and copy it into your suite with its Playwright `baseURL` set. The spec imports only `@playwright/test`. For a standalone recheck of one existing test, use the following command.

```sh
node "$RB" verify tests/cart.spec.ts --grep 'Undo restores' \
  --before http://127.0.0.1:4173 --after http://127.0.0.1:4174
```

| Verdict | Meaning | Exit |
| --- | --- | --- |
| `caught` | The same test failed on the broken build and passed on the fix. | 0 |
| `missed` | It passed on both builds at the same checkpoints. | 1 |
| `regressed` | It passed before and failed after. | 1 |
| `inconclusive` | The comparison didn't establish a stable result. | 2 |

## How it decides

1. Replay each build twice in fresh browser contexts. Require a stable difference on the same route.
2. Keep the first navigation. Remove groups of actions, then individual actions. Accept a cut only if both observed results survive. The default budget is 48 candidates. This can leave a longer solution than the global minimum.
3. Take viewport screenshots and target crops. Emit the test and run that file through Playwright Test twice per build with retries disabled. Verify that the failed assertion matches the observation. Changed spec contents, inconsistent outcomes, missing locators, failed navigation and setup errors can invalidate the result.
4. Keep `evidence.json` with each attempt, the spec hash and assertion details. The optional original test has its own `original.json`. Early failures produce `error.json`. The HTML report is self-contained.

This prototype supports one Chromium page, literal actions and one final checkpoint. Use `--locale`, `--width` and `--height` to reproduce a specific environment. The line check counts distinct text row positions for simple horizontal text with consistent typography. It expects the same text on both builds. General occlusion, multi-tab sessions, arbitrary helper code, server-side state reset and project-specific Playwright setup are outside this version. Run the exported test in your normal suite before merging it.

## Background

[The earlier comparison](numbers/RESULTS.md) found that an agent using stock Playwright could already identify all three visual reproductions. That's why Rebreak focuses on leaving a small, verified regression test behind. The [BlameFrame train fixture and Blood engine](LEGACY.md) remain available separately.

[MIT license for Rebreak](rebreak/LICENSE)
