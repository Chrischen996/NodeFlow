import type { AiDecision, AiInsight, AiOpsSummary } from './aiOps'
import type { PetState } from './aiPet'
import type { PetChatEffect } from './petChat'

export type AiProtocol = 'auto' | 'responses' | 'chat'
export type AiReasoningEffort = 'off' | 'low' | 'medium' | 'high'

export type AiSettings = {
  apiUrl: string
  apiKey: string
  model: string
  protocol: AiProtocol
  reasoningEffort: AiReasoningEffort
}

export type PublicAiConfig = {
  hasServerKey: boolean
  apiUrl: string
  model: string
  protocol: AiProtocol
  reasoningEffort: AiReasoningEffort
}

export type AiChatMessage = {
  role: 'user' | 'assistant'
  content: string
}

export type AiNodeContext = {
  id: string
  name: string
  location?: string
  host?: string
  health?: string
  pi?: string
  docker?: string
  vpn?: string
  cpu?: number
  memory?: number
  disk?: number
  latency?: number
  jitter?: number
  loss?: number
  uptime?: string
  version?: string
  note?: string
  lastHeartbeatSeconds?: number | null
}

export type AiPetContext = {
  pet: {
    name: string
    level: number
    mood: string
    moodLabel: string
    energy: number
    bond: number
  }
  summary: AiOpsSummary
  nodes: AiNodeContext[]
  insights: AiInsight[]
  decisions: AiDecision[]
}

export type AiReplyMeta = {
  model: string
  protocol: 'responses' | 'chat'
  reasoningEffort: AiReasoningEffort
  reasoningApplied: boolean
  stopReason?: 'final' | 'tool_call'
  toolCalls?: number
  steps?: number
}

export type AiAgentTraceItem = {
  tool: string
  arguments: Record<string, unknown>
  result: unknown
}

export type AiAgentToolCall = {
  kind: 'tool_call'
  tool: string
  arguments: Record<string, unknown>
  error?: string
  meta?: AiReplyMeta
}

export type AiAgentFinal = {
  kind: 'final'
  reply: string
  effect: PetChatEffect | null
  effects: PetChatEffect[]
  meta?: AiReplyMeta
}

export type AiAgentTurn = AiAgentToolCall | AiAgentFinal

export type AiReply = {
  reply: string
  effect: PetChatEffect | null
  meta?: AiReplyMeta
}

export const defaultAiSettings: AiSettings = {
  apiUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: 'gpt-5-mini',
  protocol: 'auto',
  reasoningEffort: 'medium',
}

const settingsStorageKey = 'nodeflow.ai-provider.v1'
const sessionKeyStorageKey = 'nodeflow.ai-provider.key'
const protocols = new Set<AiProtocol>(['auto', 'responses', 'chat'])
const efforts = new Set<AiReasoningEffort>(['off', 'low', 'medium', 'high'])

function clean(value: unknown, fallback: string) {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

export function loadAiSettings(): AiSettings {
  try {
    const stored = JSON.parse(window.localStorage.getItem(settingsStorageKey) ?? '{}') as Partial<AiSettings>
    const apiKey = window.sessionStorage.getItem(sessionKeyStorageKey) ?? ''
    return {
      apiUrl: clean(stored.apiUrl, defaultAiSettings.apiUrl),
      apiKey,
      model: clean(stored.model, defaultAiSettings.model),
      protocol: protocols.has(stored.protocol as AiProtocol) ? stored.protocol as AiProtocol : defaultAiSettings.protocol,
      reasoningEffort: efforts.has(stored.reasoningEffort as AiReasoningEffort)
        ? stored.reasoningEffort as AiReasoningEffort
        : defaultAiSettings.reasoningEffort,
    }
  } catch {
    return defaultAiSettings
  }
}

export function saveAiSettings(settings: AiSettings) {
  const normalized: AiSettings = {
    apiUrl: clean(settings.apiUrl, defaultAiSettings.apiUrl),
    apiKey: settings.apiKey.trim(),
    model: clean(settings.model, defaultAiSettings.model),
    protocol: protocols.has(settings.protocol) ? settings.protocol : 'auto',
    reasoningEffort: efforts.has(settings.reasoningEffort) ? settings.reasoningEffort : 'medium',
  }
  try {
    window.localStorage.setItem(settingsStorageKey, JSON.stringify({
      apiUrl: normalized.apiUrl,
      model: normalized.model,
      protocol: normalized.protocol,
      reasoningEffort: normalized.reasoningEffort,
    }))
    if (normalized.apiKey) window.sessionStorage.setItem(sessionKeyStorageKey, normalized.apiKey)
    else window.sessionStorage.removeItem(sessionKeyStorageKey)
  } catch {
    // The model still works in memory when browser storage is unavailable.
  }
  return normalized
}

export function hasStoredAiSettings() {
  try {
    return Boolean(window.localStorage.getItem(settingsStorageKey) || window.sessionStorage.getItem(sessionKeyStorageKey))
  } catch {
    return false
  }
}

export function validateAiSettings(settings: AiSettings) {
  const apiUrl = settings.apiUrl.trim()
  if (!apiUrl) return '请填写 API URL'
  try {
    const parsed = new URL(apiUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'API URL 只支持 http 或 https'
    if (parsed.username || parsed.password) return 'API URL 不能包含账号密码'
  } catch {
    return 'API URL 格式无效'
  }
  if (!settings.model.trim()) return '请填写模型名称'
  return ''
}

export async function fetchPublicAiConfig(signal?: AbortSignal): Promise<PublicAiConfig> {
  const response = await fetch('/api/ai/config', { cache: 'no-store', signal })
  if (!response.ok) throw new Error(`AI 配置接口 HTTP ${response.status}`)
  const data = await response.json() as Partial<PublicAiConfig>
  return {
    hasServerKey: Boolean(data.hasServerKey),
    apiUrl: clean(data.apiUrl, defaultAiSettings.apiUrl),
    model: clean(data.model, defaultAiSettings.model),
    protocol: protocols.has(data.protocol as AiProtocol) ? data.protocol as AiProtocol : 'auto',
    reasoningEffort: efforts.has(data.reasoningEffort as AiReasoningEffort)
      ? data.reasoningEffort as AiReasoningEffort
      : 'medium',
  }
}

export function buildAiPetContext(input: {
  petName: string
  state: PetState
  summary: AiOpsSummary
  nodes?: AiNodeContext[]
  nodeNames?: Record<string, string>
  insights: AiInsight[]
  decisions: AiDecision[]
}): AiPetContext {
  const activeInsights = input.insights.filter((insight) => insight.status !== 'resolved')
  const activeIds = new Set(activeInsights.map((insight) => insight.id))
  const nodes = input.nodes?.length
    ? input.nodes
    : Object.entries(input.nodeNames ?? {}).map(([id, name]) => ({ id, name }))
  return {
    pet: {
      name: input.petName,
      level: input.state.level,
      mood: input.state.mood,
      moodLabel: input.state.moodLabel,
      energy: input.state.energy,
      bond: input.state.bond,
    },
    summary: input.summary,
    nodes,
    insights: activeInsights,
    decisions: input.decisions.filter((decision) => activeIds.has(decision.insightId)),
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function isPetChatEffect(value: unknown): value is PetChatEffect {
  if (!isRecord(value) || typeof value.type !== 'string') return false
  if (value.type === 'action') return ['feed', 'play', 'comfort', 'pat'].includes(String(value.action))
  if (value.type === 'skin') return ['codex', 'nova', 'dewey', 'fireball'].includes(String(value.skin))
  if (value.type === 'wander') return typeof value.enabled === 'boolean'
  if (value.type === 'open-ai' || value.type === 'open-workbench') return true
  if (value.type === 'focus-node') return typeof value.nodeId === 'string' && typeof value.nodeName === 'string'
  if (value.type === 'acknowledge' || value.type === 'resolve') {
    return typeof value.insightId === 'string' && typeof value.nodeName === 'string'
  }
  if (value.type === 'run-decision') {
    return typeof value.decisionId === 'string' && typeof value.decisionLabel === 'string' && typeof value.nodeName === 'string'
  }
  return false
}

function parseMeta(rawMeta: unknown): AiReplyMeta | undefined {
  if (!isRecord(rawMeta) || typeof rawMeta.model !== 'string' || (rawMeta.protocol !== 'responses' && rawMeta.protocol !== 'chat')) return undefined
  const meta: AiReplyMeta = {
    model: rawMeta.model,
    protocol: rawMeta.protocol,
    reasoningEffort: efforts.has(rawMeta.reasoningEffort as AiReasoningEffort)
      ? rawMeta.reasoningEffort as AiReasoningEffort
      : 'off',
    reasoningApplied: Boolean(rawMeta.reasoningApplied),
  }
  if (rawMeta.stopReason === 'final' || rawMeta.stopReason === 'tool_call') meta.stopReason = rawMeta.stopReason
  if (typeof rawMeta.toolCalls === 'number' && Number.isFinite(rawMeta.toolCalls)) meta.toolCalls = Math.max(0, Math.round(rawMeta.toolCalls))
  if (typeof rawMeta.steps === 'number' && Number.isFinite(rawMeta.steps)) meta.steps = Math.max(1, Math.round(rawMeta.steps))
  return meta
}

export async function requestAgentTurn(input: {
  messages: AiChatMessage[]
  context: AiPetContext
  trace?: AiAgentTraceItem[]
  settings: AiSettings
  signal?: AbortSignal
}): Promise<AiAgentTurn> {
  const response = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: input.messages,
      context: input.context,
      trace: input.trace ?? [],
      config: {
        apiUrl: input.settings.apiUrl,
        apiKey: input.settings.apiKey,
        model: input.settings.model,
        protocol: input.settings.protocol,
        reasoningEffort: input.settings.reasoningEffort,
      },
    }),
    signal: input.signal,
  })
  const raw = await response.text()
  let data: unknown = null
  try {
    data = JSON.parse(raw)
  } catch {
    data = null
  }
  if (!response.ok) {
    const error = isRecord(data) && typeof data.error === 'string' ? data.error : `AI 服务 HTTP ${response.status}`
    throw new Error(error)
  }
  if (!isRecord(data)) throw new Error('AI 服务返回格式错误')
  const meta = parseMeta(data.meta)
  if (data.kind === 'tool_call') {
    if (typeof data.tool !== 'string' || !data.tool.trim() || !isRecord(data.arguments)) {
      throw new Error('AI Agent 工具调用格式错误')
    }
    return {
      kind: 'tool_call',
      tool: data.tool.trim(),
      arguments: data.arguments,
      error: typeof data.error === 'string' ? data.error : undefined,
      meta,
    }
  }
  if (typeof data.reply !== 'string') throw new Error('AI 服务返回格式错误')
  if (!data.reply.trim()) throw new Error('AI 服务返回空回复')
  const effects = Array.isArray(data.effects)
    ? data.effects.filter(isPetChatEffect)
    : isPetChatEffect(data.effect) ? [data.effect] : []
  return {
    kind: 'final',
    reply: data.reply,
    effect: effects[0] ?? null,
    effects,
    meta,
  }
}

export async function requestAiReply(input: {
  messages: AiChatMessage[]
  context: AiPetContext
  settings: AiSettings
  signal?: AbortSignal
}): Promise<AiReply> {
  const result = await requestAgentTurn(input)
  if (result.kind !== 'final') throw new Error('AI 服务返回了未完成的 Agent 工具调用')
  return { reply: result.reply, effect: result.effect, meta: result.meta }
}
