import { test, expect } from '@playwright/test'

test.use({ viewport: {"width":480,"height":330}, locale: "en-US", reducedMotion: 'reduce', serviceWorkers: 'block' })

test("Undo restores the cart total", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", {"name":"Remove"}).click();
  await page.getByRole("button", {"name":"Undo"}).click();
  const result = page.getByTestId("total")
  await expect(result).toBeVisible()
  await expect(result).toHaveText("$48.00", { timeout: 2000 })
})
