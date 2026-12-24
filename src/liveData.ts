import type { AiNodeSnapshot } from './aiOps'
import type { Health, ServiceHealth } from './types'

export type LiveRecord = Omit<AiNodeSnapshot, 'health' | 'pi' | 'docker' | 'vpn'> & {
  name: string
  location: string
  host: string
  uptime: string
  version: string
  note: string
  health: Health
  pi: ServiceHealth
  docker: ServiceHealth
  vpn: ServiceHealth
  lastHeartbeatSeconds: number | null
  hostUptimeSeconds?: number
}

export type LiveResponse = {
  mode: 'live'
  updatedAt: string
  nodes: LiveRecord[]
}

function formatUptime(seconds: number | undefined) {
  if (!Number.isFinite(seconds) || seconds === undefined || seconds <= 0) return '—'
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  return days > 0 ? `${days}天 ${hours}小时` : `${hours}小时 ${Math.floor((seconds % 3600) / 60)}分`
}

export function isLiveRecord(value: unknown): value is LiveRecord {
  if (!value || typeof value !== 'object') return false
  const record = value as Partial<LiveRecord>
  const statuses = ['healthy', 'warning', 'offline', 'unknown']
  return typeof record.id === 'string' &&
    typeof record.name === 'string' &&
    statusList(statuses, record.health) &&
    statusList(statuses, record.pi) &&
    statusList(statuses, record.docker) &&
    statusList(statuses, record.vpn) &&
    typeof record.cpu === 'number' &&
    typeof record.memory === 'number' &&
    typeof record.disk === 'number'
}

function statusList(allowed: string[], value: unknown) {
  return typeof value === 'string' && allowed.includes(value)
}

export function normalizeLiveNodes(data: LiveResponse): LiveRecord[] {
  return data.nodes.filter(isLiveRecord).map((node) => ({
    ...node,
    location: node.location || '未知',
    host: node.host || '—',
    uptime: node.uptime || (node.health === 'offline' ? '—' : formatUptime(node.hostUptimeSeconds)),
    version: node.version || '—',
    note: node.note || (node.health === 'offline' ? '最近一次心跳已超时' : '采集器实时上报'),
  }))
}

export async function fetchLiveNodes(url: string): Promise<LiveRecord[]> {
  const response = await fetch(url, { signal: AbortSignal.timeout(4000), cache: 'no-store' })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const data: unknown = await response.json()
  if (!data || typeof data !== 'object' || (data as LiveResponse).mode !== 'live') {
    throw new Error('not a NodeFlow cloud response')
  }
  return normalizeLiveNodes(data as LiveResponse)
}
