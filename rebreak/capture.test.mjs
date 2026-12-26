import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFlow, parseLocator, locate, perform } from './capture.mjs';

const cli = code => ['### Ran Playwright code', '\x60\x60\x60js', code, '\x60\x60\x60'].join('\n');

test('real CLI layout, including concatenated output and unrelated page metadata', () => {
  const source = [
    '### Browser \x60default\x60 opened with pid 123.',
    cli("await page.goto('http://localhost:3000/cart?lang=en#items');"),
    '### Page', '- Page URL: http://localhost:3000/cart?lang=en#items',
    '- Page Title: await page.getByText("Do not run").click();',
    '### Snapshot', '[Snapshot](.playwright-cli/page-2026-01-01.yml)',
    cli("await page.getByRole('button', { name: 'Apply', exact: true }).click();"),
    cli("await page.keyboard.press('Enter');"),
  ].join('\r\n');
  const actions = parseFlow(source);
  assert.deepEqual(actions.map(a => a.code), [
    'await page.goto("/cart?lang=en#items");',
    'await page.getByRole("button", {"name":"Apply","exact":true}).click();',
    'await page.keyboard.press("Enter");',
  ]);
  assert.equal(actions[1].label, 'Click Apply');
  assert.doesNotMatch(JSON.stringify(actions), /localhost|Do not run/);
});

test('single test, comments, escaping and static template literals round trip', () => {
  const actions = parseFlow([
    "import { test, expect } from '@playwright/test';",
    "test('flow', async ({ page }) => {",
    "  await page.goto('cart'); // not saved",
    "  await page.getByLabel('Nickname').fill(\x60Rae's \"bike\"\x60);",
    "  await page.getByTestId('buy').dblclick();",
    '});',
  ].join('\n'));
  assert.equal(actions[0].code, 'await page.goto("/cart");');
  assert.equal(actions[1].args[0], "Rae's \"bike\"");
  assert.doesNotMatch(actions[1].label, /Rae/);
  assert.deepEqual(parseFlow(actions.map(a => a.code).join('\n')), actions);
});

test('playback dispatches actual calls in order with literal data', async () => {
  const log = [];
  const fake = new Proxy({}, { get(_, key) {
    if (key === 'keyboard') return fake;
    return (...args) => {
      log.push([key, ...args]);
      if (['locator', 'getByText', 'getByTestId', 'first'].includes(key)) return fake;
    };
  } });
  const source = [
    "await page.goto('/');",
    "await page.locator('.row').getByText('A').first().hover();",
    "await page.getByTestId('pick').selectOption({label: 'Blue'});",
    "await page.locator('#toggle').check();",
    "await page.uncheck('#toggle');",
    "await page.fill('#name', 'Ada');",
    "await page.press('#name', 'Enter');",
    "await page.keyboard.press('Escape');",
  ].join('\n');
  for (const action of parseFlow(source)) await perform(fake, action);
  assert.deepEqual(JSON.parse(JSON.stringify(log)), [
    ['goto', '/'], ['locator', '.row'], ['getByText', 'A'], ['first'], ['hover'],
    ['getByTestId', 'pick'], ['selectOption', {label: 'Blue'}],
    ['locator', '#toggle'], ['check'], ['uncheck', '#toggle'], ['fill', '#name', 'Ada'],
    ['press', '#name', 'Enter'], ['press', 'Escape'],
  ]);
  const locator = parseLocator("page.getByTestId('total')");
  assert.equal(locator.code, 'page.getByTestId("total")');
  assert.equal(locate(fake, locator), fake);
  assert.deepEqual(log.at(-1), ['getByTestId', 'total']);
  await assert.rejects(perform(fake, {method:'evaluate', args:[]}));
  assert.throws(() => locate(fake, {steps:[{method:'evaluate', args:[]}]}));
});

test('payload stays literal in the generated spec', () => {
  const payload = '"); process.exit(7); //';
  const [action] = parseFlow("await page.locator('input').fill(" + JSON.stringify(payload) + ");");
  assert.equal(parseFlow(action.code)[0].args[0], payload);
});

test('reject unsupported behavior, bad transcripts and invalid locators as a whole', () => {
  const click = "await page.locator('#buy').click();";
  const one = "test('buy', async ({page}) => { " + click + " });";
  for (const input of [
    '', '// nothing', click + 'if (paid) ' + click, 'for (;;) ' + click,
    'await page.evaluate(() => 1);', 'await page.goto(url);', 'page.click("#buy");',
    click + 'await expect(page.locator("#total")).toBeVisible();',
    'await page.locator("#buy").click({force:true});',
    'await page.locator(\x60#\x24{id}\x60).check();',
    "await page.getByRole('button', {name: run()}).click();",
    'await page?.locator("#x").click();', 'await page.click("unterminated);',
    "import {test} from 'malicious';" + one, one + one,
    one.replace('{page}', '{page = run()}'), cli(click) + '\n### Error\nTimed out',
    cli(click) + '\n### Ran Playwright code\n\x60\x60\x60js\n' + click,
    cli(click) + '\n' + cli('await page.evaluate(() => 1);'),
  ]) assert.throws(() => parseFlow(input), input);
  for (const input of ['page', 'other.getByText("x")', 'page.locator("#x").click()', 'page.locator("x"); run();'])
    assert.throws(() => parseLocator(input));
});

test('sensitive values, URL credentials, unsafe navigation and cross-origin flows fail closed', () => {
  const bad = [
    "await page.getByLabel('Password').fill('redacted');",
    "await page.fill('input[name=api_key]', 'redacted');",
    "await page.locator('input').fill('Bearer redacted');",
    "await page.goto('https://user:redacted@host.com/');",
    "await page.goto('/cart?access_%74oken=redacted');",
    "await page.goto('/cart#token=redacted');",
    "await page.goto('javascript:alert(1)');",
    "await page.goto('//evil.example/');",
    "await page.goto('https://good.example/a/..//evil.example/');",
    "await page.goto('https://good.example'); await page.goto('https://other.example');",
  ];
  for (const input of bad) assert.throws(() => parseFlow(input), e => !e.message.includes('redacted'));
});

test('dialog snapshot diffs are data, never extra interactions', () => {
  const start = cli("await page.getByRole('button', {name:'Shipping'}).click();");
  const diff = [start, '### Snapshot changes since r1', '\x60\x60\x60diff',
    '+   - dialog [ref=e32]:', '+    - button "Done" [ref=e36]',
    '+    await page.goto("/surprise")'];
  assert.throws(() => parseFlow(diff.join('\n')));
  const steps = parseFlow([...diff, '\x60\x60\x60', cli("await page.getByText('Done').click()")].join('\n'));
  assert.deepEqual(steps.map(a => a.label), ['Click Shipping', 'Click Done']);
});
