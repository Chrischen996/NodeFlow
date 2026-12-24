import type { IncomingMessage, ServerResponse } from 'node:http'

export type AiProtocol = 'auto' | 'responses' | 'chat'
export type AiReasoningEffort = 'off' | 'low' | 'medium' | 'high'

export type PublicAiConfig = {
  hasServerKey: boolean
  apiUrl: string
  model: string
  protocol: AiProtocol
  reasoningEffort: AiReasoningEffort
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
  effect: Record<string, unknown> | null
  effects: Record<string, unknown>[]
  meta?: AiReplyMeta
}

export type AiAgentTurn = AiAgentToolCall | AiAgentFinal

export type AiReply = {
  reply: string
  effect: Record<string, unknown> | null
  meta: AiReplyMeta
}

export const MAX_BODY_BYTES: number
export function getPublicAiConfig(): PublicAiConfig
export function validateApiUrl(apiUrl: string, options?: { allowPrivate?: boolean }): URL
export function redactSecrets(value: unknown, apiKey?: string): string
export function reasoningUnsupported(status: number, raw: string): boolean
export function extractProviderText(data: unknown, protocol: 'responses' | 'chat'): string
export function generateAiReply(payload: unknown): Promise<AiReply>
export function generateAgentTurn(payload: unknown): Promise<AiAgentTurn>
export function handleAiRequest(request: IncomingMessage, response: ServerResponse, pathname: string): Promise<boolean>
