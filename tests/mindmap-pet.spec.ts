import { expect, test } from './fixtures'
import { openWorkbench } from './helpers'
import type { Locator, Page } from '@playwright/test'

type PublicAiConfig = {
  hasServerKey: boolean
  apiUrl: string
  model: string
  protocol: 'auto' | 'responses' | 'chat'
  reasoningEffort: 'off' | 'low' | 'medium' | 'high'
}

const agentMeta = {
  model: 'mindmap-agent',
  protocol: 'chat',
  reasoningEffort: 'medium',
  reasoningApplied: true,
}

async function mockAiConfig(page: Page, config: PublicAiConfig) {
  await page.route('**/api/ai/config', (route) => route.fulfill({ json: config }))
}

async function openMindMap(page: Page) {
  await openWorkbench(page)
  await page.getByRole('button', { name: /AI 电子宠物 Codex/ }).click()
  await expect(page.getByRole('region', { name: 'AI 电子宠物 Codex' })).toBeVisible()
  const mindmap = page.locator('.floating-pet-mindmap')
  await expect(mindmap).toBeVisible()
  return mindmap
}

async function sendMessage(page: Page, text: string) {
  const input = page.getByLabel('和宠物聊天')
  await input.fill(text)
  await input.press('Enter')
}

async function expectScrolledToBottom(page: Page) {
  await expect.poll(async () => page.locator('.floating-pet-mindmap-scroll').evaluate((element) =>
    element.scrollHeight - element.scrollTop - element.clientHeight,
  )).toBeLessThanOrEqual(4)
}

function branchAnswer(branch: Locator) {
  return branch.locator('.floating-pet-chat-msg.pet').last()
}

test.describe('Excalidraw-style pet mind map', () => {
  test('opens as a whiteboard mind map with a connected welcome branch', async ({ page }) => {
    await openMindMap(page)

    await expect(page.locator('.floating-pet-mind-root')).toBeVisible()
    await expect(page.locator('.floating-pet-mind-root')).toContainText('Codex')
    await expect(page.locator('.floating-pet-mind-root')).toContainText(/agent/i)
    await expect(page.locator('.floating-pet-mind-root')).toContainText('Lv.1')
    await expect(page.locator('.floating-pet-mindmap-scroll')).toBeVisible()
    await expect(page.locator('.floating-pet-mind-links')).toBeVisible()
    await expect(page.locator('.floating-pet-chat-row')).toHaveCount(0)

    const branches = page.locator('.floating-pet-mind-branch')
    await expect(branches).toHaveCount(1)
    await expect(branches.first().locator('.floating-pet-mind-topic')).toContainText('持续值守')
    await expect(branches.first().locator('.floating-pet-mind-children')).toBeVisible()
    await expect(page.locator('.floating-pet-chat-msg.pet').first()).toContainText('主机心跳中断')
    await expect(page.locator('.floating-pet-chat-msg.pet').first()).toContainText('直接和我聊天')

    await expect.poll(async () => page.locator('.floating-pet-mind-links path').count()).toBeGreaterThan(0)
  })

  test('renders a multi-step Agent turn as topic, tool, and answer nodes', async ({ page }) => {
    await mockAiConfig(page, {
      hasServerKey: true,
      apiUrl: 'https://server.example.test/v1',
      model: 'mindmap-agent',
      protocol: 'chat',
      reasoningEffort: 'medium',
    })
    let releaseFirst: (() => void) | undefined
    const firstRequestGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    let requests = 0
    await page.route('**/api/ai/chat', async (route) => {
      requests += 1
      if (requests === 1) {
        await firstRequestGate
        await route.fulfill({
          json: {
            kind: 'tool_call',
            tool: 'summarize_ops',
            arguments: {},
            meta: { ...agentMeta, stopReason: 'tool_call', toolCalls: 1, steps: 1 },
          },
        })
        return
      }
      if (requests === 2) {
        await route.fulfill({
          json: {
            kind: 'tool_call',
            tool: 'list_insights',
            arguments: { nodeId: 'NF-SZ-01' },
            meta: { ...agentMeta, stopReason: 'tool_call', toolCalls: 2, steps: 2 },
          },
        })
        return
      }
      await route.fulfill({
        json: {
          kind: 'final',
          reply: '巡检完成：深圳节点心跳中断，建议先检查电源、网络和采集器进程。',
          effects: [],
          meta: { ...agentMeta, stopReason: 'final', toolCalls: 2, steps: 3 },
        },
      })
    })

    const mindmap = await openMindMap(page)
    const initialPaths = await page.locator('.floating-pet-mind-links path').count()
    await sendMessage(page, '帮我做一次完整巡检，重点排查深圳节点')

    await expect(page.locator('.floating-pet-mind-branch')).toHaveCount(2)
    await expect(page.locator('.floating-pet-chat-msg.pet').filter({ hasText: 'Agent 正在规划' })).toBeVisible()
    releaseFirst?.()

    const branch = page.locator('.floating-pet-mind-branch').last()
    await expect(branch.locator('.floating-pet-mind-topic')).toContainText('帮我做一次完整巡检，重点排查深圳节点')
    await expect(branchAnswer(branch)).toContainText('巡检完成：深圳节点心跳中断')
    await expect(branch.locator('.floating-pet-mind-tool')).toHaveCount(2)
    await expect(branch.locator('.floating-pet-mind-tool').nth(0)).toContainText('汇总集群状态')
    await expect(branch.locator('.floating-pet-mind-tool').nth(1)).toContainText('检查 深圳 · 节点 01 异常')
    await expect(branch.locator('.floating-pet-agent-trace')).toContainText(
      'Agent · 汇总集群状态 → 检查 深圳 · 节点 01 异常',
    )
    await expect(branch.locator('.floating-pet-chat-msg.user')).toContainText('帮我做一次完整巡检')
    await expect(branch.locator('.floating-pet-mind-answer')).toBeVisible()
    await expect(branch.locator('.floating-pet-chat-msg.pet').filter({ hasText: 'Agent 正在规划' })).toHaveCount(0)

    expect(requests).toBe(3)
    await expect.poll(async () => page.locator('.floating-pet-mind-links path').count()).toBeGreaterThan(initialPaths)
    await expectScrolledToBottom(page)

    const panelBox = await page.locator('.floating-pet-panel').boundingBox()
    expect(panelBox?.width).toBe(340)
    expect(panelBox?.height).toBe(440)
    const overflow = await page.locator('.floating-pet-mindmap-scroll').evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }))
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth + 1)
    const canvasOverflow = await mindmap.evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }))
    expect(canvasOverflow.scrollWidth).toBeLessThanOrEqual(canvasOverflow.clientWidth + 1)
  })

  test('collapses and expands branches independently', async ({ page }) => {
    await openMindMap(page)
    const branches = page.locator('.floating-pet-mind-branch')
    const welcome = branches.first()
    const welcomeToggle = welcome.locator('[data-mind-branch-toggle]')
    await expect(welcomeToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(welcome.locator('.floating-pet-mind-children')).toBeVisible()

    await welcomeToggle.click()
    await expect(welcomeToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(welcome.locator('.floating-pet-mind-children')).toBeHidden()
    await expect(page.locator('.floating-pet-chat-msg.pet').first()).toBeHidden()

    await sendMessage(page, '摸摸头')
    await expect(branches).toHaveCount(2)
    await expect(branchAnswer(branches.last())).toContainText('Codex 眯起眼睛')

    const nextBranch = branches.last()
    const nextToggle = nextBranch.locator('[data-mind-branch-toggle]')
    await expect(nextToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(nextBranch.locator('.floating-pet-mind-children')).toBeVisible()
    await expect(welcomeToggle).toHaveAttribute('aria-expanded', 'false')

    await nextToggle.click()
    await expect(nextToggle).toHaveAttribute('aria-expanded', 'false')
    await expect(nextBranch.locator('.floating-pet-mind-children')).toBeHidden()

    await nextToggle.click()
    await expect(nextToggle).toHaveAttribute('aria-expanded', 'true')
    await expect(nextBranch.locator('.floating-pet-mind-answer')).toBeVisible()
    await expect(welcomeToggle).toHaveAttribute('aria-expanded', 'false')
  })

  test('grows ordered branches for consecutive local Agent commands', async ({ page }) => {
    let aiRequests = 0
    await page.route('**/api/ai/chat', async (route) => {
      aiRequests += 1
      await route.fulfill({ json: { reply: '不应出现', effect: null } })
    })

    await openMindMap(page)
    const initialPaths = await page.locator('.floating-pet-mind-links path').count()
    await sendMessage(page, '帮我巡检一下')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('巡检完成')
    await sendMessage(page, '摸摸头')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('Codex 眯起眼睛')
    await sendMessage(page, '看看深圳然后定位它')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('已定位到 深圳 · 节点 01')

    const branches = page.locator('.floating-pet-mind-branch')
    await expect(branches).toHaveCount(4)
    await expect(branches.nth(0).locator('.floating-pet-mind-topic')).toContainText('持续值守')
    await expect(branches.nth(1).locator('.floating-pet-mind-topic')).toContainText('帮我巡检一下')
    await expect(branches.nth(2).locator('.floating-pet-mind-topic')).toContainText('摸摸头')
    await expect(branches.nth(3).locator('.floating-pet-mind-topic')).toContainText('看看深圳然后定位它')

    await expect(branches.nth(1).locator('.floating-pet-mind-tool')).toHaveCount(2)
    await expect(branchAnswer(branches.nth(1))).toContainText('巡检完成')
    await expect(branches.nth(1).locator('.floating-pet-mind-answer')).toBeVisible()
    await expect(branches.nth(1).locator('.floating-pet-agent-trace')).toContainText(
      'Agent · 查看集群总览 → 分析活跃异常',
    )
    await expect(branches.nth(2).locator('.floating-pet-mind-tool')).toHaveCount(0)
    await expect(branchAnswer(branches.nth(2))).toContainText('Codex 眯起眼睛')
    await expect(branches.nth(2).locator('.floating-pet-mind-answer')).toBeVisible()
    await expect(branches.nth(3).locator('.floating-pet-mind-tool')).toHaveCount(2)
    await expect(branchAnswer(branches.nth(3))).toContainText('已定位到 深圳 · 节点 01')
    await expect(branches.nth(3).locator('.floating-pet-mind-answer')).toBeVisible()
    await expect(branches.nth(3).locator('.floating-pet-agent-trace')).toContainText(
      'Agent · 查看 深圳 · 节点 01 状态 → 定位 深圳 · 节点 01',
    )
    expect(aiRequests).toBe(0)

    await expect.poll(async () => page.locator('.floating-pet-mind-links path').count()).toBeGreaterThan(initialPaths)
    await expectScrolledToBottom(page)
  })

  test('keeps the mind map attached and interactive while the pet is dragged', async ({ page }) => {
    await mockAiConfig(page, {
      hasServerKey: true,
      apiUrl: 'https://server.example.test/v1',
      model: 'mindmap-agent',
      protocol: 'chat',
      reasoningEffort: 'medium',
    })
    let releaseReply: (() => void) | undefined
    const replyGate = new Promise<void>((resolve) => {
      releaseReply = resolve
    })
    await page.route('**/api/ai/chat', async (route) => {
      await replyGate
      await route.fulfill({
        json: { kind: 'final', reply: 'AI 送你一个鼓励。', effects: [], meta: agentMeta },
      })
    })

    await openMindMap(page)
    await sendMessage(page, '你能送我一句鼓励吗')
    await expect(page.locator('.floating-pet-chat-msg.pet').filter({ hasText: 'Agent 正在规划' })).toBeVisible()

    const root = page.locator('.floating-pet-root')
    const widget = page.getByRole('button', { name: /AI 电子宠物 Codex/ })
    const before = (await root.boundingBox())!
    const box = (await widget.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(360, 280, { steps: 10 })
    await page.mouse.up()
    const moved = (await root.boundingBox())!
    expect(Math.abs(moved.x - before.x)).toBeGreaterThan(150)

    await expect(page.locator('.floating-pet-panel')).toBeVisible()
    await expect(page.locator('.floating-pet-mindmap')).toBeVisible()
    await expect(page.locator('.floating-pet-mind-root')).toBeVisible()
    await expect(page.locator('.floating-pet-mind-branch')).toHaveCount(2)
    releaseReply?.()

    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('AI 送你一个鼓励')
    const branch = page.locator('.floating-pet-mind-branch').last()
    await expect(branch.locator('.floating-pet-mind-answer')).toBeVisible()
    await expect.poll(async () => page.locator('.floating-pet-mind-links path').count()).toBeGreaterThan(0)
    const settled = (await root.boundingBox())!
    expect(Math.abs(settled.x - moved.x)).toBeLessThan(3)
    expect(Math.abs(settled.y - moved.y)).toBeLessThan(3)
  })
})
