import {
  requestAgentTurn,
  type AiAgentTraceItem,
  type AiChatMessage,
  type AiNodeContext,
  type AiPetContext,
  type AiReplyMeta,
  type AiSettings,
} from './aiClient'
import { respondToPetChat, type PetChatContext, type PetChatEffect, type PetChatResponse } from './petChat'

export type AgentView = 'overview' | 'nodes' | 'alerts' | 'ai'

export const MAX_AGENT_TOOL_CALLS = 3
export const MAX_AGENT_TURNS = 4
export const AGENT_TOTAL_TIMEOUT_MS = 90_000

export type AgentToolStep = {
  tool: string
  label: string
  ok: boolean
  error?: string
}

export type AgentRunResult = {
  reply: string
  effects: PetChatEffect[]
  trace: AiAgentTraceItem[]
  steps: AgentToolStep[]
  meta?: AiReplyMeta
  reasoningDegraded: boolean
}

export type PetAgentEnvironment = {
  getContext: () => AiPetContext
  executeEffect: (effect: PetChatEffect, source: 'ai') => { invalidMessage: string | null; replyOverride: string | null }
  openView: (view: AgentView) => void
  waitForState: () => Promise<void>
}

export type LocalAgentPlan = {
  reply: string
  effects: PetChatEffect[]
  steps: string[]
}

type AgentToolResult = Record<string, unknown> & { ok: boolean }

const skinValues = new Set(['codex', 'nova', 'dewey', 'fireball'])
const actionValues = new Set(['feed', 'play', 'comfort', 'pat'])
const viewValues = new Set<AgentView>(['overview', 'nodes', 'alerts', 'ai'])
const severityValues = new Set(['critical', 'warning', 'info'])
const insightStatusValues = new Set(['open', 'acknowledged', 'resolved'])
const writeTools = new Set([
  'pet_action',
  'set_pet_preferences',
  'navigate_ui',
  'update_insight_status',
  'prepare_decision',
])

function textArg(args: Record<string, unknown>, key: string, maxLength = 120) {
  const value = args[key]
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

function nodeById(context: AiPetContext, nodeId: string) {
  return context.nodes.find((node) => node.id === nodeId)
}

function insightById(context: AiPetContext, insightId: string) {
  return context.insights.find((insight) => insight.id === insightId && insight.status !== 'resolved')
}

function decisionById(context: AiPetContext, decisionId: string) {
  return context.decisions.find((decision) => decision.id === decisionId)
}

function compactNode(node: AiNodeContext) {
  return {
    id: node.id,
    name: node.name,
    health: node.health ?? 'unknown',
    cpu: node.cpu ?? null,
    memory: node.memory ?? null,
    disk: node.disk ?? null,
    latency: node.latency ?? null,
    loss: node.loss ?? null,
    note: node.note ?? '',
  }
}

function summarizeOps(context: AiPetContext): AgentToolResult {
  const counts = { healthy: 0, warning: 0, offline: 0, unknown: 0 }
  for (const node of context.nodes) {
    const health = node.health === 'healthy' || node.health === 'warning' || node.health === 'offline' ? node.health : 'unknown'
    counts[health] += 1
  }
  return {
    ok: true,
    summary: context.summary,
    nodes: { total: context.nodes.length, ...counts },
    activeInsights: context.insights.map((insight) => ({
      id: insight.id,
      nodeId: insight.nodeId,
      nodeName: insight.nodeName,
      severity: insight.severity,
      title: insight.title,
      status: insight.status,
      actionLabel: insight.actionLabel,
    })),
    pendingDecisions: context.decisions.length,
  }
}

function listNodes(context: AiPetContext, args: Record<string, unknown>): AgentToolResult {
  const status = textArg(args, 'status')
  if (status && !['healthy', 'warning', 'offline'].includes(status)) {
    return { ok: false, error: 'status 只能是 healthy、warning 或 offline' }
  }
  const query = textArg(args, 'query', 80).toLowerCase()
  const nodes = context.nodes.filter((node) => {
    if (status && node.health !== status) return false
    if (!query) return true
    return [node.id, node.name, node.location, node.host, node.note]
      .some((value) => typeof value === 'string' && value.toLowerCase().includes(query))
  })
  return {
    ok: true,
    total: nodes.length,
    nodes: nodes.slice(0, 8).map(compactNode),
    truncated: nodes.length > 8,
  }
}

function getNodeDetails(context: AiPetContext, args: Record<string, unknown>): AgentToolResult {
  const nodeId = textArg(args, 'nodeId', 80)
  if (!nodeId) return { ok: false, error: '缺少 nodeId，请先调用 list_nodes 查询节点编号' }
  const node = nodeById(context, nodeId)
  if (!node) {
    return {
      ok: false,
      error: `未找到节点 ${nodeId}`,
      availableNodeIds: context.nodes.map((item) => item.id),
    }
  }
  return {
    ok: true,
    node,
    insights: context.insights.filter((insight) => insight.nodeId === nodeId),
    decisions: context.decisions.filter((decision) => decision.nodeId === nodeId),
  }
}

function listInsights(context: AiPetContext, args: Record<string, unknown>): AgentToolResult {
  const nodeId = textArg(args, 'nodeId', 80)
  const severity = textArg(args, 'severity')
  const status = textArg(args, 'status')
  if (nodeId && !nodeById(context, nodeId)) return { ok: false, error: `未找到节点 ${nodeId}` }
  if (severity && !severityValues.has(severity)) return { ok: false, error: 'severity 只能是 critical、warning 或 info' }
  if (status && !insightStatusValues.has(status)) return { ok: false, error: 'status 只能是 open、acknowledged 或 resolved' }
  const insights = context.insights.filter((insight) => {
    if (nodeId && insight.nodeId !== nodeId) return false
    if (severity && insight.severity !== severity) return false
    if (status && insight.status !== status) return false
    return true
  })
  return {
    ok: true,
    total: insights.length,
    insights: insights.slice(0, 12),
    decisions: context.decisions.filter((decision) => insights.some((insight) => insight.id === decision.insightId)),
  }
}

export function describeAgentTool(tool: string, args: Record<string, unknown>, context: AiPetContext) {
  if (tool === 'summarize_ops') return '汇总集群状态'
  if (tool === 'list_nodes') return '列出节点'
  if (tool === 'get_node_details') {
    const nodeId = textArg(args, 'nodeId', 80)
    return nodeId ? `查看 ${nodeById(context, nodeId)?.name ?? nodeId} 详情` : '查看节点详情'
  }
  if (tool === 'list_insights') {
    const nodeId = textArg(args, 'nodeId', 80)
    return nodeId ? `检查 ${nodeById(context, nodeId)?.name ?? nodeId} 异常` : '检查活跃异常'
  }
  if (tool === 'get_pet_status') return '查看宠物状态'
  if (tool === 'pet_action') {
    const action = textArg(args, 'action')
    return action === 'feed' ? '喂数据糖' : action === 'play' ? '陪玩' : action === 'comfort' ? '安抚宠物' : '摸摸头'
  }
  if (tool === 'set_pet_preferences') return '调整宠物设置'
  if (tool === 'navigate_ui') {
    const nodeId = textArg(args, 'nodeId', 80)
    if (nodeId) return `定位 ${nodeById(context, nodeId)?.name ?? nodeId}`
    const view = textArg(args, 'view')
    return view === 'ai' ? '打开 AI 运维' : view === 'nodes' ? '打开节点管理' : view === 'alerts' ? '打开告警记录' : '返回工作台'
  }
  if (tool === 'update_insight_status') {
    const insight = insightById(context, textArg(args, 'insightId', 160))
    const operation = textArg(args, 'operation')
    return `${operation === 'resolve' ? '标记已处理' : '确认异常'}${insight ? `：${insight.nodeName}` : ''}`
  }
  if (tool === 'prepare_decision') {
    const decision = decisionById(context, textArg(args, 'decisionId', 200))
    return decision ? `调起处理建议：${decision.label}` : '调起处理建议'
  }
  return `调用工具 ${tool}`
}

async function executeAgentTool(
  tool: string,
  args: Record<string, unknown>,
  environment: PetAgentEnvironment,
): Promise<AgentToolResult> {
  const context = environment.getContext()
  if (!['summarize_ops', 'list_nodes', 'get_node_details', 'list_insights', 'get_pet_status', ...writeTools].includes(tool)) {
    return { ok: false, error: `未知工具：${tool}` }
  }
  if (tool === 'summarize_ops') return summarizeOps(context)
  if (tool === 'list_nodes') return listNodes(context, args)
  if (tool === 'get_node_details') return getNodeDetails(context, args)
  if (tool === 'list_insights') return listInsights(context, args)
  if (tool === 'get_pet_status') return { ok: true, pet: context.pet }

  let result: { invalidMessage: string | null } = { invalidMessage: null }
  let payload: Record<string, unknown> = {}

  if (tool === 'pet_action') {
    const action = textArg(args, 'action')
    if (!actionValues.has(action)) return { ok: false, error: 'action 只能是 feed、play、comfort 或 pat' }
    result = environment.executeEffect({ type: 'action', action: action as 'feed' | 'play' | 'comfort' | 'pat' }, 'ai')
    payload = { action }
  } else if (tool === 'set_pet_preferences') {
    const skin = textArg(args, 'skin')
    const hasWander = typeof args.wander === 'boolean'
    if (!skin && !hasWander) return { ok: false, error: '至少提供 skin 或 wander 其中一项' }
    if (skin && !skinValues.has(skin)) return { ok: false, error: 'skin 只能是 codex、nova、dewey 或 fireball' }
    if (skin) {
      result = environment.executeEffect({ type: 'skin', skin: skin as 'codex' | 'nova' | 'dewey' | 'fireball' }, 'ai')
      payload.skin = skin
    }
    if (hasWander) {
      const wanderResult = environment.executeEffect({ type: 'wander', enabled: Boolean(args.wander) }, 'ai')
      result = { invalidMessage: result.invalidMessage ?? wanderResult.invalidMessage }
      payload.wander = Boolean(args.wander)
    }
  } else if (tool === 'navigate_ui') {
    const nodeId = textArg(args, 'nodeId', 80)
    const view = textArg(args, 'view')
    if (nodeId) {
      const node = nodeById(context, nodeId)
      if (!node) return { ok: false, error: `未找到节点 ${nodeId}` }
      result = environment.executeEffect({ type: 'focus-node', nodeId: node.id, nodeName: node.name }, 'ai')
      payload = { nodeId: node.id, nodeName: node.name }
    } else if (viewValues.has(view as AgentView)) {
      environment.openView(view as AgentView)
      payload = { view }
    } else {
      return { ok: false, error: '需要有效的 view 或 nodeId' }
    }
  } else if (tool === 'update_insight_status') {
    const insightId = textArg(args, 'insightId', 160)
    const operation = textArg(args, 'operation')
    const insight = insightById(context, insightId)
    if (!insight) return { ok: false, error: `未找到活跃异常 ${insightId}` }
    if (operation !== 'acknowledge' && operation !== 'resolve') {
      return { ok: false, error: 'operation 只能是 acknowledge 或 resolve' }
    }
    if (operation === 'acknowledge' && insight.status !== 'open') {
      return { ok: false, error: '这条异常已经确认过，不需要重复确认' }
    }
    result = environment.executeEffect({
      type: operation,
      insightId: insight.id,
      nodeName: insight.nodeName,
    }, 'ai')
    payload = { insightId: insight.id, operation, status: operation === 'resolve' ? 'resolved' : 'acknowledged' }
  } else if (tool === 'prepare_decision') {
    const decisionId = textArg(args, 'decisionId', 200)
    const decision = decisionById(context, decisionId)
    if (!decision) return { ok: false, error: `未找到处理建议 ${decisionId}` }
    if (!insightById(context, decision.insightId)) return { ok: false, error: '对应异常已经处理或不存在' }
    result = environment.executeEffect({
      type: 'run-decision',
      decisionId: decision.id,
      decisionLabel: decision.label,
      nodeName: decision.nodeName,
    }, 'ai')
    payload = {
      decisionId: decision.id,
      nodeName: decision.nodeName,
      label: decision.label,
      requiresConfirmation: decision.requiresConfirmation || decision.action === 'restart-service',
    }
  }

  if (result.invalidMessage) return { ok: false, error: result.invalidMessage }
  if (writeTools.has(tool)) await environment.waitForState()
  return { ok: true, ...payload }
}

export async function runPetAgent(input: {
  messages: AiChatMessage[]
  settings: AiSettings
  signal: AbortSignal
  environment: PetAgentEnvironment
  onProgress?: (message: string | null) => void
}): Promise<AgentRunResult> {
  const runController = new AbortController()
  let timedOut = false
  const onExternalAbort = () => runController.abort()
  if (input.signal.aborted) runController.abort()
  else input.signal.addEventListener('abort', onExternalAbort, { once: true })
  const timeoutId = globalThis.setTimeout(() => {
    timedOut = true
    runController.abort()
  }, AGENT_TOTAL_TIMEOUT_MS)

  const trace: AiAgentTraceItem[] = []
  const steps: AgentToolStep[] = []
  let turnSettings = input.settings
  let reasoningDegraded = false
  let lastMeta: AiReplyMeta | undefined

  try {
    for (let turn = 0; turn < MAX_AGENT_TURNS; turn += 1) {
      if (input.signal.aborted) throw new DOMException('Aborted', 'AbortError')
      const result = await requestAgentTurn({
        messages: input.messages,
        context: input.environment.getContext(),
        trace,
        settings: turnSettings,
        signal: runController.signal,
      })
      if (input.signal.aborted) throw new DOMException('Aborted', 'AbortError')
      lastMeta = result.meta
      if (
        result.meta &&
        !result.meta.reasoningApplied &&
        input.settings.reasoningEffort !== 'off' &&
        turnSettings.reasoningEffort !== 'off'
      ) {
        reasoningDegraded = true
        turnSettings = { ...turnSettings, reasoningEffort: 'off' }
      }

      if (result.kind === 'final') {
        input.onProgress?.(null)
        const uniqueEffects = result.effects.filter((effect, index, effects) =>
          effects.findIndex((candidate) => JSON.stringify(candidate) === JSON.stringify(effect)) === index,
        )
        return {
          reply: result.reply,
          effects: uniqueEffects,
          trace,
          steps,
          meta: lastMeta,
          reasoningDegraded,
        }
      }

      if (trace.length >= MAX_AGENT_TOOL_CALLS) {
        throw new Error(`Agent 工具调用超过 ${MAX_AGENT_TOOL_CALLS} 次限制`)
      }
      const context = input.environment.getContext()
      const label = describeAgentTool(result.tool, result.arguments, context)
      input.onProgress?.(`Agent 正在调用：${label}…`)
      const toolResult: AgentToolResult = result.error
        ? { ok: false, error: result.error }
        : await executeAgentTool(result.tool, result.arguments, input.environment)
      if (input.signal.aborted) throw new DOMException('Aborted', 'AbortError')
      trace.push({ tool: result.tool, arguments: result.arguments, result: toolResult })
      const errorText = toolResult.ok ? undefined : String(toolResult.error ?? '工具执行失败')
      steps.push({ tool: result.tool, label, ok: toolResult.ok, error: errorText })
      input.onProgress?.(`Agent 已完成：${label}，正在继续分析…`)
    }
    throw new Error('Agent 未能在限定步数内完成回答')
  } catch (error) {
    if (timedOut) throw new Error(`Agent 任务超时（${Math.round(AGENT_TOTAL_TIMEOUT_MS / 1000)} 秒）`)
    throw error
  } finally {
    globalThis.clearTimeout(timeoutId)
    input.signal.removeEventListener('abort', onExternalAbort)
    input.onProgress?.(null)
  }
}

export function shouldRouteToAgent(question: string, localResult: PetChatResponse) {
  if (!localResult.effect) return true
  return /巡检|全面检查|整体分析|综合分析|总结|比较|对比|分析|排查|为什么|怎么优化|然后|接着|顺便|并且|同时|先.+再/.test(question)
}

function findNodeInText(text: string, context: AiPetContext) {
  const lower = text.toLowerCase()
  return context.nodes.find((node) => {
    const compact = node.name.replace(/\s*·\s*|\s+/g, '').toLowerCase()
    const city = node.name.split('·')[0]?.trim().toLowerCase()
    return lower.includes(node.id.toLowerCase()) ||
      lower.includes(node.name.toLowerCase()) ||
      lower.includes(compact) ||
      Boolean(city && city.length >= 2 && lower.includes(city))
  }) ?? null
}

function effectStepLabel(effect: PetChatEffect | null, nodeName?: string) {
  if (!effect) return nodeName ? `查看 ${nodeName} 状态` : '查询本地状态'
  if (effect.type === 'action') return effect.action === 'feed' ? '喂数据糖' : effect.action === 'play' ? '陪玩' : effect.action === 'comfort' ? '安抚宠物' : '摸摸头'
  if (effect.type === 'skin') return '切换宠物形象'
  if (effect.type === 'wander') return effect.enabled ? '开启自由溜达' : '停止自由溜达'
  if (effect.type === 'focus-node') return `定位 ${effect.nodeName}`
  if (effect.type === 'acknowledge') return `确认 ${effect.nodeName} 异常`
  if (effect.type === 'resolve') return `标记 ${effect.nodeName} 已处理`
  if (effect.type === 'run-decision') return `调起 ${effect.decisionLabel}`
  if (effect.type === 'open-ai') return '打开 AI 运维'
  return '打开工作台'
}

export function planLocalAgentTask(question: string, context: PetChatContext & { agentContext: AiPetContext }): LocalAgentPlan | null {
  const text = question.trim()
  if (/巡检|全面检查|整体情况|全局|总览|全盘|所有节点|集群概况/.test(text)) {
    const counts = { healthy: 0, warning: 0, offline: 0 }
    for (const node of context.agentContext.nodes) {
      if (node.health === 'healthy') counts.healthy += 1
      else if (node.health === 'warning') counts.warning += 1
      else if (node.health === 'offline') counts.offline += 1
    }
    const critical = context.insights.find((insight) => insight.severity === 'critical' && insight.status !== 'resolved')
    const warning = context.insights.find((insight) => insight.severity === 'warning' && insight.status !== 'resolved')
    const parts = [`巡检完成：${context.agentContext.nodes.length} 台节点中 ${counts.healthy} 台正常、${counts.warning} 台需关注、${counts.offline} 台离线。`]
    if (critical) parts.push(`最紧急的是 ${critical.nodeName}「${critical.title}」，建议${critical.actionLabel}。`)
    else if (warning) parts.push(`当前最需要关注 ${warning.nodeName}「${warning.title}」，建议${warning.actionLabel}。`)
    else parts.push('目前没有需要动手的异常，继续观察即可。')
    return {
      reply: parts.join(''),
      effects: [],
      steps: ['查看集群总览', '分析活跃异常'],
    }
  }

  if (!/然后|接着|顺便|并且|再(?:帮我|打开|定位|确认|处理|换|喂|摸|回|看|查)/.test(text)) return null
  const segments = text
    .split(/[，,]|然后|接着|顺便|并且|再(?=帮我|打开|定位|确认|处理|换|喂|摸|回|看|查)/)
    .map((part) => part.trim())
    .filter(Boolean)
  if (segments.length < 2) return null

  const replies: string[] = []
  const effects: PetChatEffect[] = []
  const steps: string[] = []
  let lastNode: AiNodeContext | null = null
  for (const segment of segments) {
    const namedNode = findNodeInText(segment, context.agentContext)
    if (namedNode) lastNode = namedNode
    const resolved = lastNode && /它|这个节点|该节点|这个异常/.test(segment)
      ? segment.replaceAll('它', lastNode.name).replaceAll('这个节点', lastNode.name).replaceAll('该节点', lastNode.name).replaceAll('这个异常', lastNode.name)
      : segment
    const result = respondToPetChat(resolved, context)
    const concrete = Boolean(result.effect) || !result.reply.startsWith('我听见啦！')
    if (!concrete) return null
    replies.push(result.reply)
    if (result.effect) effects.push(result.effect)
    steps.push(effectStepLabel(result.effect, namedNode?.name ?? lastNode?.name))
  }
  return { reply: replies.join(' '), effects, steps }
}
