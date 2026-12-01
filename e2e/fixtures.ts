import { AxeBuilder } from '@axe-core/playwright'
import { test as base, expect } from '@playwright/test'

type Fixtures = {
  /** Runs an axe accessibility scan of the current page and fails on any violation. */
  expectNoA11yViolations: () => Promise<void>
  /** Console errors and uncaught page errors collected during the test. */
  consoleErrors: string[]
}

export const test = base.extend<Fixtures>({
  consoleErrors: async ({ page }, use) => {
    const errors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text())
    })
    page.on('pageerror', (err) => errors.push(err.message))
    await use(errors)
  },
  expectNoA11yViolations: async ({ page }, use) => {
    await use(async () => {
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze()
      expect(results.violations).toEqual([])
    })
  },
})

export { expect }
