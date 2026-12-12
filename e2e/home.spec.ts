import { expect, test } from './fixtures'

test.describe('home page', () => {
  test('renders without console errors', async ({ page, consoleErrors }) => {
    const response = await page.goto('/')

    expect(response?.status()).toBe(200)
    await expect(page).toHaveTitle('Lorre Huggan')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'I build local-first software.',
    )
    expect(consoleErrors).toEqual([])
  })

  test('has no detectable accessibility violations', async ({ page, expectNoA11yViolations }) => {
    await page.goto('/')
    await expectNoA11yViolations()
  })
})
