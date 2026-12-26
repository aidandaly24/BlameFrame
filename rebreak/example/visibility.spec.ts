import { test, expect } from '@playwright/test'

test('Undo restores the bag', async ({page}) => {
  await page.goto('/')
  await page.getByRole('button', {name:'Remove'}).click()
  await page.getByRole('button', {name:'Undo'}).click()
  await expect(page.getByRole('heading', {name:'Dome lamp'})).toBeVisible()
  await expect(page.getByTestId('total')).toBeVisible()
})
