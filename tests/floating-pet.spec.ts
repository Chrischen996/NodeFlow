import { expect, test } from './fixtures'
import { openWorkbench } from './helpers'
import type { Page } from '@playwright/test'

type SavedPetMemory = {
  energy: number
  bond: number
  interactions: number
  acknowledged: number
  resolved: number
  wander: boolean
  skin: string
}

function readPetMemory(page: Page) {
  return page.evaluate(() => JSON.parse(window.localStorage.getItem('nodeflow.ai-pet.memory.v1') ?? '{}') as SavedPetMemory)
}

test.describe('draggable AI pet', () => {
  test('moves freely across the screen and keeps its position', async ({ page }) => {
    await openWorkbench(page)
    const widget = page.getByRole('button', { name: /AI 电子宠物 Codex/ })
    await expect(widget).toBeVisible()
    const root = page.locator('.floating-pet-root')
    const initial = await root.boundingBox()
    expect(initial).not.toBeNull()

    const box = (await widget.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(340, 260, { steps: 12 })
    await page.mouse.up()

    const moved = await root.boundingBox()
    expect(moved).not.toBeNull()
    expect(Math.abs(moved!.x - initial!.x)).toBeGreaterThan(150)
    expect(Math.abs(moved!.y - initial!.y)).toBeGreaterThan(100)

    await page.reload()
    await expect(page.locator('.floating-pet-root')).toBeVisible()
    const restored = await page.locator('.floating-pet-root').boundingBox()
    expect(Math.abs(restored!.x - moved!.x)).toBeLessThan(3)
    expect(Math.abs(restored!.y - moved!.y)).toBeLessThan(3)
  })

  test('opens a compact chat-only panel, reacts to insights, and can be hidden', async ({ page }) => {
    await openWorkbench(page)
    const widget = page.getByRole('button', { name: /AI 电子宠物 Codex/ })
    await widget.click()
    await expect(page.getByRole('region', { name: 'AI 电子宠物 Codex' })).toBeVisible()
    await expect(page.locator('.floating-pet-chat-msg.pet').first()).toContainText('主机心跳中断')
    await expect(page.locator('.floating-pet-chat-msg.pet').first()).toContainText('直接和我聊天')
    for (const selector of [
      '.floating-pet-speech',
      '.floating-pet-stats',
      '.floating-pet-skins',
      '.floating-pet-wander',
      '.floating-pet-workbench',
      '.floating-pet-alerts',
      '.floating-pet-chat-suggestions',
      '.floating-pet-footnote',
    ]) {
      await expect(page.locator(selector)).toHaveCount(0)
    }

    await page.getByLabel('和宠物聊天').fill('喂你吃数据糖')
    await page.getByRole('button', { name: '发送' }).click()
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('数据糖')
    await expect.poll(async () => (await readPetMemory(page)).energy).toBeGreaterThan(78)

    await page.getByRole('button', { name: '隐藏电子宠物' }).click()
    await expect(widget).toBeHidden()
    await page.getByRole('button', { name: '显示电子宠物' }).click()
    await expect(widget).toBeVisible()
  })

  test('stays available on other views without changing the bottom dock', async ({ page }) => {
    await openWorkbench(page)
    await page.getByRole('tab', { name: /AI 运维助手/ }).click()
    await expect(page.getByRole('button', { name: /AI 电子宠物 Codex/ })).toBeVisible()
    await expect(page.locator('.workspace-tab')).toHaveCount(4)
    await expect(page.locator('.workspace-tabbar')).toBeVisible()
  })

  test('switches to ChatGPT/Codex-style pet and supports free roaming', async ({ page }) => {
    await openWorkbench(page)
    const widget = page.getByRole('button', { name: /AI 电子宠物 Codex/ })
    await expect(widget).toBeVisible()
    await expect(page.locator('.skin-codex .codex-antenna')).toBeVisible()

    await widget.click()
    const chatInput = page.getByLabel('和宠物聊天')
    await chatInput.fill('换成猫耳')
    await chatInput.press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('Nova')
    await expect(page.getByRole('button', { name: /AI 电子宠物 Nova/ })).toBeVisible()

    await chatInput.fill('换成 Codex')
    await chatInput.press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('Codex')
    await expect(page.locator('.floating-pet-widget.skin-codex')).toBeVisible()

    await page.getByRole('button', { name: '收起宠物面板' }).click()
    const root = page.locator('.floating-pet-root')
    const before = await root.boundingBox()
    await expect.poll(async () => {
      const current = await root.boundingBox()
      return Math.abs(current!.x - before!.x) + Math.abs(current!.y - before!.y)
    }, { timeout: 6000 }).toBeGreaterThan(3)

    await widget.click()
    await page.getByLabel('和宠物聊天').fill('别乱跑')
    await page.getByLabel('和宠物聊天').press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('停在原地')
    await expect.poll(async () => (await readPetMemory(page)).wander).toBe(false)
    await page.reload()
    await expect(page.locator('.floating-pet-widget.skin-codex')).toBeVisible()
  })

  test('renders the ChatGPT-style sprite with knot badge, squash, and speech bubble', async ({ page }) => {
    await openWorkbench(page)
    const widget = page.getByRole('button', { name: /AI 电子宠物 Codex/ })
    await expect(page.locator('.skin-codex .codex-pet .cx-body')).toBeVisible()
    await expect(page.locator('.skin-codex .cx-knot')).toBeVisible()

    await page.evaluate(() => {
      const target = document.querySelector<HTMLElement>('.floating-pet-widget')!
      const state = window as Window & { __petSquashCount?: number }
      state.__petSquashCount = 0
      new MutationObserver(() => {
        if (target.classList.contains('squashing')) state.__petSquashCount = (state.__petSquashCount ?? 0) + 1
      }).observe(target, { attributes: true, attributeFilter: ['class'] })
    })
    await widget.click()
    await expect.poll(() => page.evaluate(() => (window as Window & { __petSquashCount?: number }).__petSquashCount ?? 0)).toBeGreaterThan(0)
    await page.getByLabel('和宠物聊天').fill('摸摸头')
    await page.getByLabel('和宠物聊天').press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('蹭了蹭')
    await page.getByRole('button', { name: '收起宠物面板' }).click()
    await expect(page.locator('.floating-pet-bubble')).toBeVisible()
  })

  test('keeps the Codex eyebrows horizontally mirrored in alert state', async ({ page }) => {
    await openWorkbench(page)
    await expect(page.locator('.floating-pet-widget.skin-codex')).toHaveClass(/mood-alert/)
    const alertBrows = page.locator('.cx-brows-alert')
    await expect(alertBrows).toHaveCSS('opacity', '1')
    await expect(alertBrows).toHaveCSS('transform', 'none')

    const geometry = await page.evaluate(() => {
      const svg = document.querySelector<SVGSVGElement>('.skin-codex .codex-pet')!
      const paths = [...document.querySelectorAll<SVGPathElement>('.cx-brows-alert path')]
      const svgBox = svg.getBoundingClientRect()
      const boxes = paths.map((path) => {
        const box = path.getBoundingClientRect()
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom }
      })
      return { center: (svgBox.left + svgBox.right) / 2, boxes }
    })

    expect(geometry.boxes).toHaveLength(2)
    const [left, right] = geometry.boxes
    expect(Math.abs(left.left + right.right - geometry.center * 2)).toBeLessThan(1)
    expect(Math.abs(left.right + right.left - geometry.center * 2)).toBeLessThan(1)
    expect(Math.abs(left.top - right.top)).toBeLessThan(1)
    expect(Math.abs(left.bottom - right.bottom)).toBeLessThan(1)
  })

  test('uses the compact chat panel to answer and navigate', async ({ page }) => {
    await openWorkbench(page)
    await page.getByRole('button', { name: /AI 电子宠物 Codex/ }).click()
    await expect(page.locator('.floating-pet-workbench')).toHaveCount(0)

    const chatInput = page.getByLabel('和宠物聊天')
    await chatInput.fill('异常怎么办？')
    await chatInput.press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('建议')

    await chatInput.fill('打开 AI 运维')
    await chatInput.press('Enter')
    await expect(page.getByRole('heading', { name: 'AI 运维助手' })).toBeVisible()
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('AI 运维助手')

    await chatInput.fill('回到工作台')
    await chatInput.press('Enter')
    await expect(page.getByRole('heading', { name: '集群运行树' })).toBeVisible()
  })

  test('handles pet care, skin changes, and node queries through conversation', async ({ page }) => {
    await openWorkbench(page)
    await page.getByRole('button', { name: /AI 电子宠物 Codex/ }).click()
    const chatInput = page.getByLabel('和宠物聊天')

    await chatInput.fill('摸摸头')
    await chatInput.press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('Codex 眯起眼睛')
    await expect.poll(async () => (await readPetMemory(page)).interactions).toBe(1)
    expect((await readPetMemory(page)).bond).toBeGreaterThan(42)

    await chatInput.fill('换成猫耳')
    await chatInput.press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('Nova')
    await expect(page.locator('.floating-pet-widget.skin-nova')).toBeVisible()

    await chatInput.fill('深圳怎么了')
    await chatInput.press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('主机心跳中断')

    await chatInput.fill('定位深圳')
    await chatInput.press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('已定位到 深圳')
    await expect(page.locator('.side-node.selected')).toContainText('深圳')

    await chatInput.fill('确认深圳异常')
    await chatInput.press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('已确认 深圳')
    await expect.poll(async () => (await readPetMemory(page)).acknowledged).toBe(1)

    await chatInput.fill('深圳已经处理好了')
    await chatInput.press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('记为已处理')
    await expect.poll(async () => (await readPetMemory(page)).resolved).toBe(1)
  })
})
