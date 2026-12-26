// A recording of a developer reviewing a bag. Run only on disposable shops.
await page.goto('/');
await page.getByRole('button', {name: 'Shipping'}).click();
await page.getByRole('button', {name: 'Done'}).click();
await page.getByRole('button', {name: 'Gift note'}).click();
await page.getByLabel('Gift message').fill('For Sam');
await page.getByRole('button', {name: 'Done'}).click();
await page.getByRole('button', {name: 'Remove'}).click();
await page.getByRole('button', {name: 'Undo'}).click();
await page.getByRole('button', {name: 'Returns'}).click();
await page.getByRole('button', {name: 'Done'}).click();
