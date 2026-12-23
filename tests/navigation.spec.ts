import { expect, test } from './fixtures'
import { openWorkbench } from './helpers'

test.describe('canvas modes and workspace navigation', () => {
  test('remote control canvas follows the selected host and animates every edge', async ({ page }) => {
    await openWorkbench(page)

    await page.locator('.react-flow__node[data-id="NF-GZ-01"]').click({ position: { x: 130, y: 130 } })
    await page.getByRole('tab', { name: '远程控制链路' }).click()

    const canvas = page.locator('.control-canvas')
    await expect(canvas.locator('.react-flow__node')).toHaveCount(10)
    await expect(canvas.locator('.react-flow__edge')).toHaveCount(9)
    await expect(canvas.locator('.react-flow__edge.animated')).toHaveCount(9)
    await expect(canvas).toContainText('目标电脑：广州 · 节点 01 · 仅演示')

    const animations = await canvas.locator('.react-flow__edge-path').evaluateAll((paths) => paths.map((path) => getComputedStyle(path).animationName))
    expect(animations).toEqual(Array(9).fill('control-edge-flow'))
  })

  test('switches between the workbench, node inventory and alert history', async ({ page }) => {
    await openWorkbench(page)

    await page.getByRole('tab', { name: '节点管理' }).click()
    await expect(page.getByRole('heading', { name: '节点管理' })).toBeVisible()
    await expect(page.locator('.data-table tbody tr')).toHaveCount(6)

    await page.getByRole('tab', { name: /告警记录/ }).click()
    await expect(page.getByRole('heading', { name: '告警记录' })).toBeVisible()
    await expect(page.locator('.event-table tbody tr')).toHaveCount(4)

    await page.getByRole('tab', { name: '工作台' }).click()
    await expect(page.getByRole('heading', { name: '集群运行树' })).toBeVisible()
  })
})
