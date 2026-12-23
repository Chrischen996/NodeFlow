import { expect, type Page } from '@playwright/test'

export type Box = {
  x: number
  y: number
  left: number
  right: number
  top: number
  bottom: number
  width: number
  height: number
}

export async function openWorkbench(page: Page) {
  await page.goto('/')
  await expect(page.locator('.workbench-canvas .react-flow__node[data-id="collector"]')).toBeVisible()
  await expect(page.locator('.workbench-canvas .react-flow__node[data-id^="NF-"]')).toHaveCount(6)
  await expect(page.locator('.workbench-canvas .react-flow__edge')).toHaveCount(12)
}

type OverlapBox = Pick<Box, 'left' | 'right' | 'top' | 'bottom'>

export function boxesOverlap(first: OverlapBox, second: OverlapBox) {
  return !(
    first.right <= second.left ||
    first.left >= second.right ||
    first.bottom <= second.top ||
    first.top >= second.bottom
  )
}

export async function findEdgeHitPoint(page: Page, edgeId: string) {
  return page.evaluate((id) => {
    const edge = document.querySelector(`.workbench-canvas .react-flow__edge[data-id="${id}"]`)
    const hitArea = edge?.querySelector('.react-flow__edge-interaction')
    const rect = hitArea?.getBoundingClientRect()
    if (!rect) return null

    for (let row = 1; row < 24; row += 1) {
      for (let column = 1; column < 48; column += 1) {
        const x = rect.left + (rect.width * column) / 48
        const y = rect.top + (rect.height * row) / 24
        const hit = document.elementFromPoint(x, y)
        if (hit?.closest('.react-flow__edge')?.getAttribute('data-id') === id) return { x, y }
      }
    }

    return null
  }, edgeId)
}
