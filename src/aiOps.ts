export type AiSeverity = 'critical' | 'warning' | 'info'
export type AiCategory = 'offline' | 'docker' | 'vpn' | 'pi' | 'network' | 'resource'
export type AiAction = 'observe' | 'inspect' | 'retry' | 'restart-service' | 'escalate'
export type AiStatus = 'open' | 'acknowledged' | 'resolved'
export type ServiceKey = 'pi' | 'docker' | 'vpn'

export type AiNodeSnapshot = {
  id: string
  name: string
  health: 'healthy' | 'warning' | 'offline'
  pi: 'healthy' | 'warning' | 'offline' | 'unknown'
  docker: 'healthy' | 'warning' | 'offline' | 'unknown'
  vpn: 'healthy' | 'warning' | 'offline' | 'unknown'
  cpu: number
  memory: number
  disk: number
  latency: number
  jitter: number
  loss: number
  lastHeartbeatSeconds?: number
}

export type AiEventSnapshot = {
  nodeId: string
  title: string
  detail: string
  tone: 'healthy' | 'warning' | 'offline'
}

export type AiOperationRef = {
  nodeId: string
  serviceName: string
  state: 'running' | 'success' | 'failed'
}

export type AiInsight = {
  id: string
  nodeId: string
  nodeName: string
  category: AiCategory
  severity: AiSeverity
  title: string
  summary: string
  evidence: string[]
  recommendedAction: AiAction
  actionLabel: string
  safeToAutoRun: boolean
  confidence: number
  createdAt: string
  status: AiStatus
  service?: ServiceKey
}

export type AiDecision = {
  id: string
  insightId: string
  nodeId: string
  nodeName: string
  action: AiAction
  label: string
  reason: string
  priority: 'high' | 'medium' | 'low'
  requiresConfirmation: boolean
  service?: ServiceKey
}

export type AiOpsSummary = {
  critical: number
  warning: number
  autoWatch: number
  manualRequired: number
  headline: string
}

const stateLabel: Record<AiNodeSnapshot['pi'], string> = {
  healthy: '正常',
  warning: '需关注',
  offline: '离线',
  unknown: '未知',
}

const severityRank: Record<AiSeverity, number> = { critical: 0, warning: 1, info: 2 }
const serviceNames: Record<ServiceKey, string> = { pi: 'Pi Node', docker: 'Docker Engine', vpn: 'OpenConnect VPN' }

function insight(
  node: AiNodeSnapshot,
  category: AiCategory,
  severity: AiSeverity,
  title: string,
  evidence: string[],
  recommendedAction: AiAction,
  actionLabel: string,
  confidence: number,
  service?: ServiceKey,
): AiInsight {
  return {
    id: `${node.id}:${category}`,
    nodeId: node.id,
    nodeName: node.name,
    category,
    severity,
    title,
    summary: `${node.name}：${title}，建议${actionLabel}。`,
    evidence,
    recommendedAction,
    actionLabel,
    safeToAutoRun: recommendedAction === 'observe',
    confidence: Math.min(0.98, Math.max(0.5, Number(confidence.toFixed(2)))),
    createdAt: '实时监测',
    status: 'open',
    service,
  }
}

export function analyzeNodeSnapshot(nodes: AiNodeSnapshot[], events: AiEventSnapshot[] = []): AiInsight[] {
  const findings: AiInsight[] = []

  for (const node of nodes) {
    const eventEvidence = events
      .filter((event) => event.nodeId === node.id && event.tone !== 'healthy')
      .slice(0, 2)
      .map((event) => `告警：${event.title}`)

    const heartbeatAge = typeof node.lastHeartbeatSeconds === 'number' ? node.lastHeartbeatSeconds : 0
    if (node.health === 'offline' || heartbeatAge > 15) {
      findings.push(insight(
        node, 'offline', 'critical', '主机心跳中断',
        [`连续 ${heartbeatAge > 15 ? Math.round(heartbeatAge) : 15} 秒未收到采集器心跳`, ...eventEvidence],
        'escalate', '检查电源、网络与采集器进程', 0.96,
      ))
      continue
    }

    if (node.docker !== 'healthy' && node.docker !== 'unknown') {
      const diskHigh = node.disk >= 80
      const critical = node.docker === 'offline'
      const dockerEvidence = [
        `Docker Engine：${stateLabel[node.docker]}`,
        `磁盘使用率 ${node.disk}%${diskHigh ? '（偏高）' : ''}`,
        ...eventEvidence,
      ]
      findings.push(insight(
        node, 'docker', critical ? 'critical' : 'warning',
        diskHigh ? 'Docker 引擎异常且磁盘偏高' : 'Docker Engine 响应异常',
        dockerEvidence,
        'restart-service',
        diskHigh ? '重启 Docker Engine 并清理镜像日志' : '重启 Docker Engine',
        critical ? 0.92 : 0.84,
        'docker',
      ))
    }

    if (node.pi !== 'healthy' && node.pi !== 'unknown') {
      findings.push(insight(
        node, 'pi', node.pi === 'offline' ? 'critical' : 'warning',
        'Pi Node 服务异常',
        [`Pi Node：${stateLabel[node.pi]}`, ...eventEvidence],
        'restart-service', '重启 Pi Node 服务',
        node.pi === 'offline' ? 0.9 : 0.8,
        'pi',
      ))
    }

    if (node.vpn !== 'healthy' && node.vpn !== 'unknown') {
      findings.push(insight(
        node, 'vpn', node.vpn === 'offline' ? 'critical' : 'warning',
        'OpenConnect 隧道异常',
        [`OpenConnect：${stateLabel[node.vpn]}`, `延迟 ${node.latency} ms · 抖动 ${node.jitter} ms · 丢包 ${node.loss}%`, ...eventEvidence],
        'retry', '重连 OpenConnect 隧道',
        node.vpn === 'offline' ? 0.91 : 0.82,
        'vpn',
      ))
    }

    const risk = node.latency > 100 || node.loss > 3 || node.cpu >= 85
    const watch = node.latency > 70 || node.jitter > 20 || node.cpu >= 75
    if (risk || watch) {
      findings.push(insight(
        node, 'network', risk ? 'warning' : 'info',
        risk ? '疑似网络卡顿' : '网络质量波动',
        [`延迟 ${node.latency} ms · 抖动 ${node.jitter} ms · 丢包 ${node.loss}%`, `CPU ${node.cpu}% · 内存 ${node.memory}%`, ...eventEvidence],
        risk ? 'inspect' : 'observe',
        risk ? '排查链路与主机负载' : '继续自动观察',
        risk ? 0.86 : 0.72,
      ))
      continue
    }

    if (node.disk >= 80 && node.docker === 'healthy') {
      findings.push(insight(
        node, 'resource', 'warning', '磁盘使用率偏高',
        [`磁盘使用率 ${node.disk}%`, ...eventEvidence],
        'inspect', '清理磁盘空间', 0.78,
      ))
    } else if (node.memory >= 80) {
      findings.push(insight(
        node, 'resource', 'warning', '内存使用率偏高',
        [`内存使用率 ${node.memory}%`, ...eventEvidence],
        'observe', '继续自动观察', 0.74,
      ))
    }
  }

  return findings.sort((first, second) =>
    severityRank[first.severity] - severityRank[second.severity] ||
    second.confidence - first.confidence ||
    first.id.localeCompare(second.id),
  )
}

export function planAiHandling(insights: AiInsight[], operations: AiOperationRef[] = []): AiDecision[] {
  return insights
    .filter((item) => item.status !== 'resolved')
    .map((item) => {
      const cooldown = item.recommendedAction === 'restart-service' && operations.some((operation) =>
        operation.nodeId === item.nodeId && operation.serviceName === (item.service ? serviceNames[item.service] : '') && operation.state !== 'failed',
      )
      const action: AiAction = cooldown ? 'observe' : item.recommendedAction
      const label = cooldown ? '刚执行过重启，先观察' : item.actionLabel
      const reason = cooldown
        ? '该服务已有近期重启记录，避免连续重启导致二次中断。'
        : `${item.evidence[0]}；置信度 ${Math.round(item.confidence * 100)}%。`
      return {
        id: `decision-${item.id}`,
        insightId: item.id,
        nodeId: item.nodeId,
        nodeName: item.nodeName,
        action,
        label,
        reason,
        priority: item.severity === 'critical' ? 'high' : item.severity === 'warning' ? 'medium' : 'low',
        requiresConfirmation: action !== 'observe',
        service: item.service,
      } satisfies AiDecision
    })
}

export function summarizeAiOps(insights: AiInsight[], decisions: AiDecision[]): AiOpsSummary {
  const active = insights.filter((item) => item.status !== 'resolved')
  const critical = active.filter((item) => item.severity === 'critical').length
  const warning = active.filter((item) => item.severity === 'warning').length
  const autoWatch = decisions.filter((item) => !item.requiresConfirmation).length
  const manualRequired = decisions.filter((item) => item.requiresConfirmation).length
  const headline = active.length === 0
    ? '当前未发现需要 AI 介入的异常，所有节点保持稳定。'
    : `AI 已识别 ${active.length} 项异常：${critical} 项严重、${warning} 项需关注，${manualRequired} 项建议需人工确认。`
  return { critical, warning, autoWatch, manualRequired, headline }
}
