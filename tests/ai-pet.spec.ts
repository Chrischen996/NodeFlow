import { expect, test } from './fixtures'
import { openWorkbench } from './helpers'
import type { Page } from '@playwright/test'

type PublicAiConfig = {
  hasServerKey: boolean
  apiUrl: string
  model: string
  protocol: 'auto' | 'responses' | 'chat'
  reasoningEffort: 'off' | 'low' | 'medium' | 'high'
}

async function mockAiConfig(page: Page, config: PublicAiConfig) {
  await page.route('**/api/ai/config', (route) => route.fulfill({ json: config }))
}

async function openChatPanel(page: Page) {
  await openWorkbench(page)
  await page.getByRole('button', { name: /AI 电子宠物 Codex/ }).click()
  await expect(page.getByRole('region', { name: 'AI 电子宠物 Codex' })).toBeVisible()
}

const agentMeta = {
  model: 'test-agent',
  protocol: 'chat',
  reasoningEffort: 'medium',
  reasoningApplied: true,
}

test.describe('real AI pet conversation', () => {
  test('configures URL, key, model, protocol and reasoning through the local proxy', async ({ page }) => {
    await mockAiConfig(page, {
      hasServerKey: false,
      apiUrl: 'https://api.openai.com/v1',
      model: 'gpt-5-mini',
      protocol: 'auto',
      reasoningEffort: 'medium',
    })
    const requestBodies: Record<string, any>[] = []
    await page.route('**/api/ai/chat', async (route) => {
      requestBodies.push(route.request().postDataJSON())
      await route.fulfill({
        json: {
          reply: '这是来自真实模型配置的回复。',
          effect: null,
          meta: { model: 'test-reasoner', protocol: 'chat', reasoningEffort: 'high', reasoningApplied: true },
        },
      })
    })

    await openChatPanel(page)
    const settingsButton = page.getByRole('button', { name: 'AI 设置' })
    await expect(settingsButton).toHaveAttribute('data-config-loading', 'false')
    await settingsButton.click()

    const panel = page.locator('.floating-pet-panel')
    const panelBox = await panel.boundingBox()
    expect(panelBox?.width).toBe(340)
    expect(panelBox?.height).toBe(440)

    const secretKey = 'sk-test-secret-12345678'
    await page.getByLabel('API URL').fill('https://models.example.test/v1')
    await page.getByLabel('API Key').fill(secretKey)
    await page.getByLabel('模型').fill('test-reasoner')
    await page.getByLabel('接口协议').selectOption('chat')
    await page.getByLabel('思考等级').selectOption('high')
    await page.getByRole('button', { name: '保存 AI 设置' }).click()

    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('test-reasoner（思考等级：高）')
    await expect(settingsButton).toHaveAttribute('data-ai-mode', 'ai')

    await page.getByLabel('和宠物聊天').fill('你能给我一些额外的建议吗')
    await page.getByLabel('和宠物聊天').press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('这是来自真实模型配置的回复')

    const requestBody = requestBodies[0]
    expect(requestBody?.config).toEqual({
      apiUrl: 'https://models.example.test/v1',
      apiKey: secretKey,
      model: 'test-reasoner',
      protocol: 'chat',
      reasoningEffort: 'high',
    })
    expect(requestBody?.messages.at(-1)).toEqual({ role: 'user', content: '你能给我一些额外的建议吗' })
    expect(requestBody?.context.nodes).toHaveLength(6)
    expect(requestBody?.context.insights.length).toBeGreaterThan(0)

    const storage = await page.evaluate(() => ({
      local: window.localStorage.getItem('nodeflow.ai-provider.v1') ?? '',
      session: window.sessionStorage.getItem('nodeflow.ai-provider.key') ?? '',
      allLocal: JSON.stringify(window.localStorage),
    }))
    expect(storage.local).toContain('test-reasoner')
    expect(storage.local).toContain('high')
    expect(storage.local).not.toContain(secretKey)
    expect(storage.allLocal).not.toContain(secretKey)
    expect(storage.session).toBe(secretKey)

    await page.reload()
    await openChatPanel(page)
    await page.getByRole('button', { name: 'AI 设置' }).click()
    await expect(page.getByLabel('API URL')).toHaveValue('https://models.example.test/v1')
    await expect(page.getByLabel('API Key')).toHaveValue(secretKey)
    await expect(page.getByLabel('模型')).toHaveValue('test-reasoner')
    await expect(page.getByLabel('接口协议')).toHaveValue('chat')
    await expect(page.getByLabel('思考等级')).toHaveValue('high')
  })

  test('uses a server key and keeps the latest pet position while an AI effect is pending', async ({ page }) => {
    await mockAiConfig(page, {
      hasServerKey: true,
      apiUrl: 'https://server.example.test/v1',
      model: 'server-model',
      protocol: 'responses',
      reasoningEffort: 'low',
    })
    const requestBodies: Record<string, any>[] = []
    await page.route('**/api/ai/chat', async (route) => {
      requestBodies.push(route.request().postDataJSON())
      await new Promise((resolve) => setTimeout(resolve, 650))
      await route.fulfill({
        json: {
          reply: 'AI 送你一个鼓励。',
          effect: { type: 'action', action: 'pat' },
          meta: { model: 'server-model', protocol: 'responses', reasoningEffort: 'low', reasoningApplied: true },
        },
      })
    })

    await openChatPanel(page)
    const settingsButton = page.getByRole('button', { name: 'AI 设置' })
    await expect(settingsButton).toHaveAttribute('data-ai-mode', 'ai')
    await settingsButton.click()
    await expect(page.locator('.floating-pet-settings-status')).toContainText('服务端已配置 Key')
    await page.getByRole('button', { name: '保存 AI 设置' }).click()

    await page.getByLabel('和宠物聊天').fill('你能送我一句鼓励吗')
    await page.getByLabel('和宠物聊天').press('Enter')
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

    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('AI 送你一个鼓励')
    const settled = (await root.boundingBox())!
    expect(Math.abs(settled.x - moved.x)).toBeLessThan(3)
    expect(Math.abs(settled.y - moved.y)).toBeLessThan(3)
    expect(requestBodies[0]?.config).toMatchObject({
      apiUrl: 'https://server.example.test/v1',
      apiKey: '',
      model: 'server-model',
      protocol: 'responses',
      reasoningEffort: 'low',
    })
  })

  test('bypasses the model for deterministic pet commands and preserves effects', async ({ page }) => {
    await mockAiConfig(page, {
      hasServerKey: true,
      apiUrl: 'https://server.example.test/v1',
      model: 'server-model',
      protocol: 'chat',
      reasoningEffort: 'medium',
    })
    let aiRequests = 0
    await page.route('**/api/ai/chat', async (route) => {
      aiRequests += 1
      await route.fulfill({ json: { reply: '不应出现', effect: null } })
    })

    await openChatPanel(page)
    await expect(page.getByRole('button', { name: 'AI 设置' })).toHaveAttribute('data-ai-mode', 'ai')
    await page.getByLabel('和宠物聊天').fill('摸摸头')
    await page.getByLabel('和宠物聊天').press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('Codex 眯起眼睛')
    expect(aiRequests).toBe(0)

    await page.getByLabel('和宠物聊天').fill('定位深圳')
    await page.getByLabel('和宠物聊天').press('Enter')
    await expect(page.locator('.side-node.selected')).toContainText('深圳')
    expect(aiRequests).toBe(0)
  })

  test('shows an explicit local fallback when the model request fails', async ({ page }) => {
    await mockAiConfig(page, {
      hasServerKey: true,
      apiUrl: 'https://server.example.test/v1',
      model: 'server-model',
      protocol: 'chat',
      reasoningEffort: 'medium',
    })
    await page.route('**/api/ai/chat', (route) => route.fulfill({
      json: { reply: '', effect: null },
    }))

    await openChatPanel(page)
    await expect(page.getByRole('button', { name: 'AI 设置' })).toHaveAttribute('data-ai-mode', 'ai')
    const chatInput = page.getByLabel('和宠物聊天')
    await chatInput.fill('异常怎么办？')
    await chatInput.press('Enter')

    const lastMessage = page.locator('.floating-pet-chat-msg.pet').last()
    await expect(lastMessage).toContainText('建议')
    await expect(lastMessage).toContainText('真实 AI 请求失败，已使用本地回复：AI 服务返回空回复')
    await expect(chatInput).toBeEnabled()
  })

  test('runs a multi-step read tool loop and displays its trace', async ({ page }) => {
    await mockAiConfig(page, {
      hasServerKey: true,
      apiUrl: 'https://server.example.test/v1',
      model: 'test-agent',
      protocol: 'chat',
      reasoningEffort: 'medium',
    })
    const requestBodies: Record<string, any>[] = []
    await page.route('**/api/ai/chat', async (route) => {
      requestBodies.push(route.request().postDataJSON())
      const step = requestBodies.length
      if (step === 1) {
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
      if (step === 2) {
        await route.fulfill({
          json: {
            kind: 'tool_call',
            tool: 'list_insights',
            arguments: { nodeId: 'NF-SZ-01' },
            meta: { ...agentMeta, stopReason: 'tool_call', toolCalls: 1, steps: 2 },
          },
        })
        return
      }
      await route.fulfill({
        json: {
          kind: 'final',
          reply: '巡检完成：深圳节点当前有 1 项严重异常，主机心跳已中断，建议先检查电源、网络和采集器进程。',
          effects: [],
          meta: { ...agentMeta, stopReason: 'final', toolCalls: 0, steps: 3 },
        },
      })
    })

    await openChatPanel(page)
    await page.getByLabel('和宠物聊天').fill('帮我做一次完整巡检，重点排查深圳节点')
    await page.getByLabel('和宠物聊天').press('Enter')

    const lastMessage = page.locator('.floating-pet-chat-msg.pet').last()
    await expect(lastMessage).toContainText('巡检完成')
    await expect(page.locator('.floating-pet-agent-trace').last()).toContainText(
      'Agent · 汇总集群状态 → 检查 深圳 · 节点 01 异常',
    )
    expect(requestBodies).toHaveLength(3)
    expect(requestBodies[0]?.trace).toEqual([])
    expect(requestBodies[1]?.trace[0]?.tool).toBe('summarize_ops')
    expect(requestBodies[2]?.trace[1]?.tool).toBe('list_insights')
    expect(requestBodies[2]?.trace[1]?.result.insights[0]?.title).toBe('主机心跳中断')
  })

  test('executes a write tool, waits for state, and re-observes the updated insight', async ({ page }) => {
    await mockAiConfig(page, {
      hasServerKey: true,
      apiUrl: 'https://server.example.test/v1',
      model: 'test-agent',
      protocol: 'chat',
      reasoningEffort: 'medium',
    })
    const requestBodies: Record<string, any>[] = []
    await page.route('**/api/ai/chat', async (route) => {
      requestBodies.push(route.request().postDataJSON())
      const step = requestBodies.length
      if (step === 1) {
        await route.fulfill({
          json: {
            kind: 'tool_call',
            tool: 'update_insight_status',
            arguments: { insightId: 'NF-SZ-01:offline', operation: 'acknowledge' },
            meta: agentMeta,
          },
        })
        return
      }
      if (step === 2) {
        await route.fulfill({
          json: {
            kind: 'tool_call',
            tool: 'list_insights',
            arguments: { nodeId: 'NF-SZ-01', status: 'acknowledged' },
            meta: agentMeta,
          },
        })
        return
      }
      await route.fulfill({
        json: {
          kind: 'final',
          reply: '已确认深圳节点的心跳异常，复查时状态也更新为已确认。',
          effects: [],
          meta: agentMeta,
        },
      })
    })

    await openChatPanel(page)
    await page.getByLabel('和宠物聊天').fill('先确认深圳异常，再检查还有哪些异常已确认')
    await page.getByLabel('和宠物聊天').press('Enter')

    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('状态也更新为已确认')
    await expect(page.locator('.floating-pet-agent-trace').last()).toContainText(
      '确认异常：深圳 · 节点 01 → 检查 深圳 · 节点 01 异常',
    )
    expect(requestBodies).toHaveLength(3)
    expect(requestBodies[1]?.context.insights.find((item: any) => item.id === 'NF-SZ-01:offline')?.status)
      .toBe('acknowledged')
    expect(requestBodies[2]?.trace[1]?.result.insights[0]).toMatchObject({
      id: 'NF-SZ-01:offline',
      status: 'acknowledged',
    })
    await expect.poll(async () => page.evaluate(() => {
      const memory = JSON.parse(window.localStorage.getItem('nodeflow.ai-pet.memory.v1') ?? '{}')
      return memory.acknowledged
    })).toBe(1)
  })

  test('prepares a confirmed decision and navigates to AI operations through tools', async ({ page }) => {
    await mockAiConfig(page, {
      hasServerKey: true,
      apiUrl: 'https://server.example.test/v1',
      model: 'test-agent',
      protocol: 'chat',
      reasoningEffort: 'medium',
    })
    const requestBodies: Record<string, any>[] = []
    await page.route('**/api/ai/chat', async (route) => {
      requestBodies.push(route.request().postDataJSON())
      if (requestBodies.length === 1) {
        await route.fulfill({
          json: {
            kind: 'tool_call',
            tool: 'prepare_decision',
            arguments: { decisionId: 'decision-NF-HZ-01:docker' },
            meta: agentMeta,
          },
        })
        return
      }
      if (requestBodies.length === 2) {
        await route.fulfill({
          json: {
            kind: 'tool_call',
            tool: 'navigate_ui',
            arguments: { view: 'ai' },
            meta: agentMeta,
          },
        })
        return
      }
      await route.fulfill({
        json: { kind: 'final', reply: '已调起重启确认，并打开 AI 运维页面。', effects: [], meta: agentMeta },
      })
    })

    await openChatPanel(page)
    const chatInput = page.getByLabel('和宠物聊天')
    await chatInput.fill('先执行杭州 Docker 的处理建议，再打开 AI 运维')
    await chatInput.press('Enter')

    await expect(page.getByRole('heading', { name: '确认模拟重启' })).toBeVisible()
    await expect(page.locator('.operation-dialog-target')).toContainText('杭州 · 节点 01')
    await page.getByRole('button', { name: '取消' }).click()
    await expect(page.getByRole('heading', { name: 'AI 运维助手' })).toBeVisible()
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('已调起重启确认')
    await expect(page.locator('.floating-pet-agent-trace').last()).toContainText(
      '调起处理建议：重启 Docker Engine 并清理镜像日志 → 打开 AI 运维',
    )
    expect(requestBodies[1]?.trace[0]?.result.requiresConfirmation).toBe(true)
    expect(requestBodies).toHaveLength(3)
  })

  test('uses a tool error to self-correct and disables unsupported reasoning on later turns', async ({ page }) => {
    await mockAiConfig(page, {
      hasServerKey: true,
      apiUrl: 'https://server.example.test/v1',
      model: 'test-agent',
      protocol: 'chat',
      reasoningEffort: 'high',
    })
    const requestBodies: Record<string, any>[] = []
    await page.route('**/api/ai/chat', async (route) => {
      requestBodies.push(route.request().postDataJSON())
      if (requestBodies.length === 1) {
        await route.fulfill({
          json: {
            kind: 'tool_call',
            tool: 'mystery_tool',
            arguments: {},
            error: '未知工具：mystery_tool',
            meta: {
              model: 'test-agent',
              protocol: 'chat',
              reasoningEffort: 'high',
              reasoningApplied: false,
            },
          },
        })
        return
      }
      await route.fulfill({
        json: {
          kind: 'final',
          reply: '已改用可用工具重新完成回答。',
          effects: [],
          meta: {
            model: 'test-agent',
            protocol: 'chat',
            reasoningEffort: 'off',
            reasoningApplied: false,
          },
        },
      })
    })

    await openChatPanel(page)
    await page.getByLabel('和宠物聊天').fill('帮我深入分析一下集群现在的情况')
    await page.getByLabel('和宠物聊天').press('Enter')

    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('已自动关闭该参数继续执行')
    await expect(page.locator('.floating-pet-agent-trace').last()).toContainText('调用工具 mystery_tool')
    expect(requestBodies).toHaveLength(2)
    expect(requestBodies[0]?.config.reasoningEffort).toBe('high')
    expect(requestBodies[1]?.config.reasoningEffort).toBe('off')
    expect(requestBodies[1]?.trace[0]).toMatchObject({
      tool: 'mystery_tool',
      result: { ok: false, error: '未知工具：mystery_tool' },
    })
  })

  test('stops an agent that exceeds the bounded tool-call budget', async ({ page }) => {
    await mockAiConfig(page, {
      hasServerKey: true,
      apiUrl: 'https://server.example.test/v1',
      model: 'test-agent',
      protocol: 'chat',
      reasoningEffort: 'medium',
    })
    let requests = 0
    await page.route('**/api/ai/chat', async (route) => {
      requests += 1
      await route.fulfill({
        json: {
          kind: 'tool_call',
          tool: 'summarize_ops',
          arguments: {},
          meta: agentMeta,
        },
      })
    })

    await openChatPanel(page)
    await page.getByLabel('和宠物聊天').fill('帮我持续分析为什么所有节点都不稳定')
    await page.getByLabel('和宠物聊天').press('Enter')

    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('Agent 工具调用超过 3 次限制')
    expect(requests).toBe(4)
    await expect(page.getByLabel('和宠物聊天')).toBeEnabled()
  })

  test('runs local multi-step inspection without a provider key', async ({ page }) => {
    let aiRequests = 0
    await page.route('**/api/ai/chat', async (route) => {
      aiRequests += 1
      await route.fulfill({ json: { reply: '不应出现', effect: null } })
    })

    await openChatPanel(page)
    const chatInput = page.getByLabel('和宠物聊天')
    await chatInput.fill('帮我巡检一下')
    await chatInput.press('Enter')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('巡检完成')
    await expect(page.locator('.floating-pet-agent-trace').last()).toContainText(
      'Agent · 查看集群总览 → 分析活跃异常',
    )

    await chatInput.fill('看看深圳然后定位它')
    await chatInput.press('Enter')
    await expect(page.locator('.side-node.selected')).toContainText('深圳')
    await expect(page.locator('.floating-pet-chat-msg.pet').last()).toContainText('已定位到 深圳 · 节点 01')
    await expect(page.locator('.floating-pet-agent-trace').last()).toContainText(
      'Agent · 查看 深圳 · 节点 01 状态 → 定位 深圳 · 节点 01',
    )
    expect(aiRequests).toBe(0)
  })
})
