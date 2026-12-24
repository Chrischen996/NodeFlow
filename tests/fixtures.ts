import { expect, test as base } from '@playwright/test'

export const test = base.extend<{ pageErrors: string[] }>({
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = []
      await page.route('**/api/ai/config', (route) => route.fulfill({
        json: {
          hasServerKey: false,
          apiUrl: 'https://api.openai.com/v1',
          model: 'gpt-5-mini',
          protocol: 'auto',
          reasoningEffort: 'medium',
        },
      }))
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(`console: ${message.text()}`)
      })
      page.on('pageerror', (error) => errors.push(`page: ${error.message}`))
      await use(errors)
      expect(errors).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
