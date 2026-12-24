import { expect, test } from './fixtures'
import { openWorkbench } from './helpers'

test.describe('AI operations assistant', () => {
  test('surfaces monitored anomalies and confirmation requirements', async ({ page }) => {
    await openWorkbench(page)
    await page.getByRole('tab', { name: /AI 运维助手/ }).click()

    await expect(page.getByRole('heading', { name: 'AI 运维助手' })).toBeVisible()
    await expect(page.locator('.ai-ops-metric')).toHaveCount(4)
    await expect(page.locator('.ai-ops-insight-card')).not.toHaveCount(0)
    await expect(page.locator('.ai-ops-decision-card')).not.toHaveCount(0)
    const insightText = await page.locator('.ai-ops-insight-card').allInnerTexts()
    const combined = insightText.join('\n')
    expect(combined).toContain('主机心跳中断')
    expect(combined).toContain('Docker')
    expect(combined).toContain('疑似网络卡顿')
    await expect(page.locator('.ai-ops-confirm-tag').first()).toBeVisible()
  })

  test('acknowledges and resolves insights', async ({ page }) => {
    await openWorkbench(page)
    await page.getByRole('tab', { name: /AI 运维助手/ }).click()

    const firstCard = page.locator('.ai-ops-insight-card').first()
    const initialCount = await page.locator('.ai-ops-insight-card').count()
    const confirmButton = firstCard.getByRole('button', { name: '确认', exact: true })
    await confirmButton.click()
    await expect(firstCard).toContainText('已确认')
    await expect(confirmButton).toBeDisabled()

    await firstCard.getByRole('button', { name: '已处理' }).click()
    await expect(page.locator('.ai-ops-insight-card')).toHaveCount(initialCount - 1)
  })

  test('routes a restart recommendation through the existing confirmation dialog', async ({ page }) => {
    await openWorkbench(page)
    await page.getByRole('tab', { name: /AI 运维助手/ }).click()

    const restartDecision = page.locator('.ai-ops-decision-card').filter({ hasText: '重启 Pi Node' }).first()
    const targetName = await restartDecision.locator('.ai-ops-card-foot > span').innerText()
    await restartDecision.getByRole('button', { name: '执行建议' }).click()

    const dialog = page.getByRole('dialog', { name: '确认模拟重启' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText(targetName)
    await dialog.getByRole('button', { name: '取消' }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.workbench-operation-item')).toHaveCount(0)

    await restartDecision.getByRole('button', { name: '执行建议' }).click()
    await dialog.getByRole('button', { name: '模拟重启', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(page.locator('.operation-toast')).toContainText('模拟完成')
    await page.getByRole('tab', { name: '工作台' }).click()
    await expect(page.locator('.workbench-operation-item')).toContainText('完成')
  })

  test('keeps the workbench status canvas intact after visiting AI view', async ({ page }) => {
    await openWorkbench(page)
    await page.getByRole('tab', { name: /AI 运维助手/ }).click()
    await page.getByRole('tab', { name: '工作台' }).click()

    await expect(page.locator('.workbench-canvas .react-flow__edge')).toHaveCount(12)
    await page.locator('.react-flow__node[data-id="NF-HZ-01"]').click({ position: { x: 130, y: 130 } })
    await expect(page.getByRole('dialog', { name: '杭州 · 节点 01' })).toBeVisible()
  })
})
