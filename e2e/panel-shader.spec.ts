import { expect, test } from './fixtures'

const CANVAS = 'canvas[aria-hidden="true"]'

test.describe('hero panel shader', () => {
  test('can be pressed, held and dragged once running', async ({ page, consoleErrors }) => {
    await page.goto('/')
    const canvas = page.locator(CANVAS)
    // Without WebGL the panel keeps its CSS gradient and is not interactive.
    const running = await canvas
      .and(page.locator('[data-ready]'))
      .waitFor({ timeout: 5_000 })
      .then(() => true)
      .catch(() => false)
    test.skip(!running, 'no WebGL in this browser')

    await canvas.scrollIntoViewIfNeeded()
    await expect(canvas).toHaveAttribute('data-interactive', '')
    await expect(canvas).toHaveCSS('cursor', 'grab')

    const box = await canvas.boundingBox()
    if (!box) throw new Error('panel canvas has no box')
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
    await page.mouse.down()
    await expect(canvas).toHaveAttribute('data-held', '')
    await expect(canvas).toHaveCSS('cursor', 'grabbing')
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.6, { steps: 5 })
    await page.mouse.up()
    await expect(canvas).not.toHaveAttribute('data-held')

    expect(consoleErrors).toEqual([])
  })

  test('ignores the pointer with reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    const canvas = page.locator(CANVAS)
    const running = await canvas
      .and(page.locator('[data-ready]'))
      .waitFor({ timeout: 5_000 })
      .then(() => true)
      .catch(() => false)
    test.skip(!running, 'no WebGL in this browser')

    await canvas.scrollIntoViewIfNeeded()
    await expect(canvas).not.toHaveAttribute('data-interactive')
    const box = await canvas.boundingBox()
    if (!box) throw new Error('panel canvas has no box')
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
    await page.mouse.down()
    await expect(canvas).not.toHaveAttribute('data-held')
    await page.mouse.up()
  })
})
