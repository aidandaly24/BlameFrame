# BlameFrame

**Git blame for screenshots.** A price disappears from a checkout. Someone fixes it, the bug comes back, then someone else repaints the button. Which commit hid the price this time?

This experiment compares two questions on one generated page. When did the color under the cursor last change? When did a particular piece of text stop showing up?

## Try the six-commit example

Use Git, Node 24.12+ and a system that can run Chromium.

```sh
npm install
npx playwright install chromium
npm test
npm run test:browser
npm run demo
```

Open `out/index.html` offline. Click the blue fill near the left edge of **Book ticket**, then select **Fare**. Compare the adjacent screenshots, inspect the Git patch and see what happens when that patch alone is reversed on the latest build.

The demo creates a disposable Git history and renders a static HTML ticket. No existing repository is modified. The text check measures ink against a controlled reference. It cannot infer history from a single PNG or judge human readability. Missing captures can turn a single boundary into a range.

The initial TypeScript implementation serves as a reference for the Blood port.
