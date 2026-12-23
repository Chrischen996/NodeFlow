import { expect, test } from './fixtures'
import { boxesOverlap, findEdgeHitPoint, openWorkbench, type Box } from './helpers'

test.describe('workbench tree', () => {
  test('renders the top-down tree and keeps controls clear of nodes', async ({ page }) => {
    await openWorkbench(page)

    await expect(page.getByRole('heading', { name: '集群运行树' })).toBeVisible()
    await expect(page.locator('.workbench-canvas .react-flow__edge.animated')).toHaveCount(12)

    const geometry = await page.evaluate(() => {
      const toBox = (element: Element): Box => {
        const rect = element.getBoundingClientRect()
        return {
          x: rect.x,
          y: rect.y,
          left: rect.left,
          right: rect.right,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        }
      }
      const nodes = [...document.querySelectorAll<HTMLElement>('.workbench-canvas .react-flow__node')]
      const hosts = nodes.filter((node) => node.dataset.id?.startsWith('NF-'))
      return {
        canvas: toBox(document.querySelector('.workbench-canvas')!),
        toolbar: toBox(document.querySelector('.workbench-screen-toolbar')!),
        legend: toBox(document.querySelector('.workbench-edge-legend')!),
        root: toBox(document.querySelector('.react-flow__node[data-id="collector"]')!),
        hosts: hosts.map((node) => ({ id: node.dataset.id!, ...toBox(node) })),
        nodes: nodes.map((node) => ({ id: node.dataset.id!, ...toBox(node) })),
      }
    })

    expect(geometry.hosts).toHaveLength(6)
    expect(geometry.root.bottom).toBeLessThanOrEqual(Math.min(...geometry.hosts.map((host) => host.top)))
    expect(geometry.toolbar.bottom).toBeLessThanOrEqual(geometry.root.top)

    for (let first = 0; first < geometry.hosts.length; first += 1) {
      for (let second = first + 1; second < geometry.hosts.length; second += 1) {
        expect(boxesOverlap(geometry.hosts[first], geometry.hosts[second]), `${geometry.hosts[first].id} overlaps ${geometry.hosts[second].id}`).toBe(false)
      }
    }

    for (const node of geometry.nodes) {
      expect(boxesOverlap(geometry.legend, node), `legend overlaps ${node.id}`).toBe(false)
      expect(node.left, `${node.id} left edge`).toBeGreaterThanOrEqual(geometry.canvas.left - 2)
      expect(node.right, `${node.id} right edge`).toBeLessThanOrEqual(geometry.canvas.right + 2)
      expect(node.top, `${node.id} top edge`).toBeGreaterThanOrEqual(geometry.canvas.top - 2)
      expect(node.bottom, `${node.id} bottom edge`).toBeLessThanOrEqual(geometry.canvas.bottom + 2)
    }
  })

  test('fits the desktop tree at 1280 by 720', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    await openWorkbench(page)

    const layout = await page.evaluate(() => {
      const toBox = (element: Element) => {
        const rect = element.getBoundingClientRect()
        return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom }
      }
      const nodes = [...document.querySelectorAll<HTMLElement>('.workbench-canvas .react-flow__node')]
      return {
        canvas: toBox(document.querySelector('.workbench-canvas')!),
        toolbar: toBox(document.querySelector('.workbench-screen-toolbar')!),
        legend: toBox(document.querySelector('.workbench-edge-legend')!),
        root: toBox(document.querySelector('.react-flow__node[data-id="collector"]')!),
        detail: toBox(document.querySelector('.react-flow__node[data-id="selected-detail"]')!),
        nodes: nodes.map((node) => ({ id: node.dataset.id!, ...toBox(node) })),
      }
    })

    expect(layout.toolbar.bottom).toBeLessThanOrEqual(layout.root.top)
    expect(layout.detail.bottom).toBeLessThanOrEqual(layout.canvas.bottom)
    for (const node of layout.nodes) {
      expect(boxesOverlap(layout.legend, node), `legend overlaps ${node.id}`).toBe(false)
    }
  })

  test('filters edges by status and restores all connections', async ({ page }) => {
    await openWorkbench(page)

    const legend = page.locator('.workbench-edge-legend')
    await expect(legend).toContainText('全部12')
    await expect(legend).toContainText('正常3')
    await expect(legend).toContainText('异常5')
    await expect(legend).toContainText('连接中断2')
    await expect(legend).toContainText('流程2')

    const warningFilter = page.getByRole('button', { name: /只看异常与需关注连线，共 5 条/ })
    await warningFilter.click()
    await expect(warningFilter).toHaveAttribute('aria-pressed', 'true')
    await expect(page.locator('.workbench-canvas-wrap')).toHaveAttribute('data-edge-filter', 'warning')
    await expect.poll(() => page.locator('.workbench-edge-warning').first().evaluate((edge) => getComputedStyle(edge).opacity)).toBe('1')
    await expect.poll(() => page.locator('.workbench-edge-healthy').first().evaluate((edge) => getComputedStyle(edge).opacity)).toBe('0.13')

    await page.getByRole('button', { name: /显示全部 12 条连线/ }).click()
    await expect(warningFilter).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('.workbench-canvas-wrap')).not.toHaveAttribute('data-edge-filter')
    await expect.poll(() => page.locator('.workbench-edge-healthy').first().evaluate((edge) => getComputedStyle(edge).opacity)).toBe('1')
  })

  test('animates edges and disables motion when requested', async ({ page }) => {
    await openWorkbench(page)

    const path = page.locator('.workbench-canvas .react-flow__edge-path').first()
    const before = await path.evaluate((element) => {
      const style = getComputedStyle(element)
      return { animationName: style.animationName, dashOffset: style.strokeDashoffset }
    })
    expect(before.animationName).toBe('control-edge-flow')

    await page.waitForTimeout(250)
    const after = await path.evaluate((element) => getComputedStyle(element).strokeDashoffset)
    expect(after).not.toBe(before.dashOffset)

    await page.emulateMedia({ reducedMotion: 'reduce' })
    await expect.poll(() => path.evaluate((element) => getComputedStyle(element).animationName)).toBe('none')
  })

  test('highlights hovered edges and selects clicked edges', async ({ page }) => {
    await openWorkbench(page)

    const edgeId = 'report-NF-SH-01'
    const point = await findEdgeHitPoint(page, edgeId)
    expect(point, `no visible hit point for ${edgeId}`).not.toBeNull()

    const edge = page.locator(`.workbench-canvas .react-flow__edge[data-id="${edgeId}"]`)
    const path = edge.locator('.react-flow__edge-path')
    await page.mouse.move(point!.x, point!.y)
    await expect.poll(() => path.evaluate((element) => getComputedStyle(element).strokeWidth)).toBe('2.8px')
    await expect.poll(() => path.evaluate((element) => getComputedStyle(element).filter)).toContain('drop-shadow')

    await page.mouse.click(point!.x, point!.y)
    await expect(edge).toHaveClass(/selected/)
  })

  test('opens the third node dialog with mouse or keyboard and restores focus', async ({ page }) => {
    await openWorkbench(page)

    const node = page.locator('.react-flow__node[data-id="NF-HZ-01"]')
    await node.click({ position: { x: 130, y: 130 } })

    const dialog = page.getByRole('dialog', { name: '杭州 · 节点 01' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('当前选中电脑 · NF-HZ-01')
    await expect(page.getByRole('button', { name: '关闭节点详情' })).toBeFocused()

    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest('.react-flow__node')?.getAttribute('data-id'))).toBe('NF-HZ-01')

    await node.focus()
    await page.keyboard.press('Enter')
    await expect(dialog).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  })

  test('updates the selected host, detail node and flow edge', async ({ page }) => {
    await openWorkbench(page)

    await page.locator('.react-flow__node[data-id="NF-GZ-01"]').click({ position: { x: 130, y: 130 } })

    await expect(page.locator('.react-flow__node[data-id="NF-GZ-01"]')).toHaveClass(/selected/)
    await expect(page.locator('.react-flow__node[data-id="selected-detail"]')).toContainText('当前选中电脑 · NF-GZ-01')
    await expect(page.locator('.react-flow__node[data-id="selected-detail"]')).toContainText('广州 · 节点 01')
    await expect(page.locator('.react-flow__edge[data-id="selected-host-detail"]')).toHaveAttribute('aria-label', 'Edge from NF-GZ-01 to selected-detail')
  })

  test('disables restart controls for an offline host', async ({ page }) => {
    await openWorkbench(page)

    await page.locator('.react-flow__node[data-id="NF-SZ-01"]').click({ position: { x: 130, y: 130 } })

    const detail = page.locator('.react-flow__node[data-id="selected-detail"]')
    await expect(detail).toContainText('当前选中电脑 · NF-SZ-01')
    await expect(detail).toContainText('暂时无法获取主机数据')
    await expect(detail.getByRole('button', { name: /模拟重启$/ })).toHaveCount(3)
    for (const button of await detail.getByRole('button', { name: /模拟重启$/ }).all()) {
      await expect(button).toBeDisabled()
    }
  })

  test('confirms and completes the local restart demo', async ({ page }) => {
    await openWorkbench(page)

    const detail = page.locator('.react-flow__node[data-id="selected-detail"]')
    const restartButton = detail.getByRole('button', { name: 'Pi Node 模拟重启' })
    await restartButton.click()

    const dialog = page.getByRole('dialog', { name: '确认模拟重启' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText('上海 · 主节点')
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.workbench-operation-item')).toHaveCount(0)

    await restartButton.click()
    await dialog.getByRole('button', { name: '模拟重启', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.operation-toast')).toContainText('正在模拟重启 上海 · 主节点 · Pi Node')
    await expect(restartButton).toBeDisabled()
    await expect(page.locator('.workbench-operation-item')).toContainText('进行中')

    await expect(page.locator('.operation-toast')).toContainText('模拟完成', { timeout: 4_000 })
    await expect(page.locator('.workbench-operation-item')).toContainText('完成')
    await expect(restartButton).toBeEnabled()
  })
})
