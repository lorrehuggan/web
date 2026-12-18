import { LOGO_PATH } from '../src/components/SiteNav/logoPath'
import { expect, test } from './fixtures'

const MARK = 'header a[href] svg[data-intro]'

test.describe('logomark entrance', () => {
  test('grows from a dot into the final mark without outgrowing it', async ({ page }) => {
    // Record the mark's drawn extent every frame from the first script onward.
    await page.addInitScript((selector) => {
      const frames: { w: number; h: number }[] = []
      Object.assign(window, { logoFrames: frames })
      const sample = () => {
        const svg = document.querySelector<SVGSVGElement>(selector)
        const phase = svg?.getAttribute('data-intro') ?? null
        if (svg && phase === 'playing') {
          const box = svg.getBBox()
          frames.push({ w: box.width, h: box.height })
        }
        if (phase !== 'done') requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    }, MARK)

    await page.goto('/')
    const mark = page.locator(MARK)
    await expect(mark).toHaveAttribute('data-intro', 'done', { timeout: 5_000 })
    await expect(mark.locator('path')).toHaveAttribute('d', LOGO_PATH)
    await expect(mark.locator('circle')).toHaveCount(0)

    const final = await mark.evaluate((svg: SVGSVGElement) => {
      const box = svg.getBBox()
      return { w: box.width, h: box.height }
    })
    const frames: { w: number; h: number }[] = JSON.parse(
      await page.evaluate(() => JSON.stringify(Reflect.get(window, 'logoFrames') ?? [])),
    )

    // Hydration past the cut-off skips the entrance; it must still end on the mark.
    test.skip(frames.length === 0, 'entrance skipped: page hydrated late')
    const [first] = frames
    expect(first?.w ?? 0).toBeLessThan(final.w * 0.25)
    for (const frame of frames) {
      expect(frame.w).toBeLessThanOrEqual(final.w + 1)
      expect(frame.h).toBeLessThanOrEqual(final.h + 1)
    }
  })

  test('shows the final mark at once with reduced motion', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    const mark = page.locator(MARK)
    await expect(mark).toHaveAttribute('data-intro', 'done')
    await expect(mark).toHaveCSS('opacity', '1')
    await expect(mark.locator('path')).toHaveAttribute('d', LOGO_PATH)
  })
})
