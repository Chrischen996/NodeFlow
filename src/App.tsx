import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AiOpsPanel from './AiOpsPanel'
import FloatingPet from './FloatingPet'
import { NodeDetailsCard } from './NodeDetailsCard'
import RemoteControlCanvas from './RemoteControlCanvas'
import WorkbenchCanvas from './WorkbenchCanvas'
import { analyzeNodeSnapshot, planAiHandling, summarizeAiOps, type AiDecision, type AiInsight, type AiStatus } from './aiOps'
import { parsePetMemory, type PetMemory } from './aiPet'
import { fetchLiveNodes } from './liveData'
import type { Health, ServiceHealth } from './types'

type View = 'overview' | 'nodes' | 'alerts' | 'ai'
type ServiceKey = 'pi' | 'docker' | 'vpn'
type OperationState = 'running' | 'success' | 'failed'

type RestartTarget = {
  nodeId: string
  nodeName: string
  service: ServiceKey
}

type OperationRecord = RestartTarget & {
  id: string
  serviceName: string
  time: string
  state: OperationState
}

type NodeRecord = {
  id: string
  name: string
  location: string
  host: string
  health: Health
  pi: ServiceHealth
  docker: ServiceHealth
  vpn: ServiceHealth
  cpu: number
  memory: number
  disk: number
  latency: number
  jitter: number
  loss: number
  uptime: string
  version: string
  note: string
  lastHeartbeatAt?: string
  lastHeartbeatSeconds?: number
}

const demoNodes: NodeRecord[] = [
  { id: 'NF-SH-01', name: '上海 · 主节点', location: '上海 / 家庭网络', host: '192.168.1.21', health: 'healthy', pi: 'healthy', docker: 'healthy', vpn: 'healthy', cpu: 38, memory: 54, disk: 62, latency: 28, jitter: 4, loss: 0, uptime: '12天 08小时', version: '0.5.2', note: '所有检查项正常' },
  { id: 'NF-SH-02', name: '上海 · 备用节点', location: '上海 / 家庭网络', host: '192.168.1.22', health: 'warning', pi: 'healthy', docker: 'healthy', vpn: 'warning', cpu: 82, memory: 76, disk: 68, latency: 94, jitter: 38, loss: 2, uptime: '6天 03小时', version: '0.5.2', note: 'VPN 延迟偏高，主机负载升高' },
  { id: 'NF-HZ-01', name: '杭州 · 节点 01', location: '杭州 / 办公网络', host: '10.0.3.18', health: 'healthy', pi: 'healthy', docker: 'warning', vpn: 'healthy', cpu: 46, memory: 67, disk: 81, latency: 42, jitter: 7, loss: 0, uptime: '4天 19小时', version: '0.5.1', note: 'Docker 磁盘空间需要关注' },
  { id: 'NF-SZ-01', name: '深圳 · 节点 01', location: '深圳 / 家庭网络', host: '192.168.31.40', health: 'offline', pi: 'unknown', docker: 'unknown', vpn: 'unknown', cpu: 0, memory: 0, disk: 0, latency: 0, jitter: 0, loss: 0, uptime: '—', version: '—', note: '最近一次心跳 18 分钟前' },
  { id: 'NF-BJ-01', name: '北京 · 节点 01', location: '北京 / 云主机', host: '10.12.0.9', health: 'healthy', pi: 'healthy', docker: 'healthy', vpn: 'healthy', cpu: 24, memory: 43, disk: 39, latency: 51, jitter: 6, loss: 0, uptime: '21天 11小时', version: '0.5.2', note: '所有检查项正常' },
  { id: 'NF-GZ-01', name: '广州 · 节点 01', location: '广州 / 家庭网络', host: '192.168.8.33', health: 'warning', pi: 'warning', docker: 'healthy', vpn: 'healthy', cpu: 59, memory: 61, disk: 57, latency: 126, jitter: 52, loss: 7, uptime: '2天 14小时', version: '0.5.2', note: '网络丢包明显，可能出现卡顿' },
]

const events = [
  { time: '10:42:18', node: 'NF-SH-02', title: 'OpenConnect 延迟持续偏高', detail: '过去 5 分钟平均延迟 94 ms，抖动 38 ms', tone: 'warning' as const },
  { time: '10:38:06', node: 'NF-GZ-01', title: '检测到网络丢包', detail: '最近 1 分钟丢包率 7%，已标记为疑似卡顿', tone: 'warning' as const },
  { time: '10:31:44', node: 'NF-HZ-01', title: 'Docker 数据盘使用率偏高', detail: '磁盘使用率达到 81%，建议检查镜像和日志', tone: 'warning' as const },
  { time: '10:24:12', node: 'NF-SZ-01', title: '节点心跳中断', detail: '18 分钟未收到主机采集器心跳', tone: 'offline' as const },
]

const healthLabel: Record<ServiceHealth, string> = { healthy: '正常', warning: '需关注', offline: '离线', unknown: '未知' }
const serviceLabels: Record<ServiceKey, string> = { pi: 'Pi Node', docker: 'Docker Engine', vpn: 'OpenConnect VPN' }
const serviceImpacts: Record<ServiceKey, string> = {
  pi: '接入真实控制后，只重启 Pi Node 对应进程或容器，期间服务可能短暂中断。',
  docker: '接入真实控制后，重启 Docker Engine 会影响这台电脑上的所有 Docker 容器。',
  vpn: '接入真实控制后，重连 VPN 可能短暂中断工作台与这台电脑的连接。',
}
const apiBase = import.meta.env.VITE_NODEFLOW_API?.trim().replace(/\/$/, '') || ''
const petStorageKey = 'nodeflow.ai-pet.memory.v1'

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true as const }
  const paths: Record<string, React.ReactNode> = {
    flow: <><rect x="3.5" y="4" width="6" height="6" rx="1.5" /><rect x="14.5" y="14" width="6" height="6" rx="1.5" /><path d="M9.5 7h2a3 3 0 0 1 3 3v4" /><path d="m12.5 12 2 2 2-2" /></>,
    nodes: <><circle cx="12" cy="12" r="2.6" /><circle cx="5" cy="6" r="1.7" /><circle cx="19" cy="6" r="1.7" /><circle cx="5" cy="18" r="1.7" /><circle cx="19" cy="18" r="1.7" /><path d="m7 7.5 3.2 3M17 7.5l-3.2 3M7 16.5l3.2-3M17 16.5l-3.2-3" /></>,
    bell: <><path d="M18 9a6 6 0 0 0-12 0c0 7-2.5 7-2.5 8.5h17C20.5 16 18 16 18 9Z" /><path d="M10 21h4" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19.4 15 .1.1 1.3 1-1.3 2.2-1.6-.6a7.7 7.7 0 0 1-1.6.9l-.3 1.7h-2.6l-.3-1.7a7.7 7.7 0 0 1-1.6-.9l-1.6.6-1.3-2.2 1.3-1a7 7 0 0 1 0-1.9l-1.3-1 1.3-2.2 1.6.6a7.7 7.7 0 0 1 1.6-.9l.3-1.7h2.6l.3 1.7a7.7 7.7 0 0 1 1.6.9l1.6-.6 1.3 2.2-1.3 1a7 7 0 0 1 0 1.8Z" transform="translate(-1 -1) scale(.92)" /></>,
    search: <><circle cx="10.8" cy="10.8" r="6.3" /><path d="m16 16 4.2 4.2" /></>,
    chevron: <path d="m9 18 6-6-6-6" />,
    down: <path d="m7 10 5 5 5-5" />,
    refresh: <><path d="M20 7v5h-5" /><path d="M4.8 10a7.5 7.5 0 0 1 12.6-3L20 12M4 17v-5h5" /><path d="M19.2 14a7.5 7.5 0 0 1-12.6 3L4 12" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
    cpu: <><rect x="5" y="5" width="14" height="14" rx="2" /><path d="M9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3" /></>,
    memory: <><rect x="3" y="7" width="18" height="10" rx="2" /><path d="M7 10v4m4-4v4m4-4v4M6 4v3m4-3v3m4-3v3m4-3v3M6 17v3m4-3v3m4-3v3m4-3v3" /></>,
    disk: <><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></>,
    signal: <><path d="M3 9a13 13 0 0 1 18 0M6 12a8.5 8.5 0 0 1 12 0m-9 3a4.2 4.2 0 0 1 6 0" /><circle cx="12" cy="18.5" r=".8" fill="currentColor" /></>,
    check: <path d="m5 12 4.5 4.5L19 7" />,
    alert: <><path d="m10.3 3.7-8 14A1.5 1.5 0 0 0 3.6 20h16.8a1.5 1.5 0 0 0 1.3-2.3l-8-14a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4m0 3h.01" /></>,
    terminal: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="m7 9 3 3-3 3m6 0h4" /></>,
    shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="m9 12 2 2 4-4" /></>,
    pet: <><path d="M7.5 10.5 6 5l4.5 2.4a7.6 7.6 0 0 1 3 0L18 5l-1.5 5.5" /><ellipse cx="12" cy="14.5" rx="6.2" ry="5.5" /><circle cx="9.8" cy="14" r=".8" fill="currentColor" /><circle cx="14.2" cy="14" r=".8" fill="currentColor" /><path d="M11 16.4h2" /></>,
  }
  return <svg {...common}>{paths[name] ?? <circle cx="12" cy="12" r="8" />}</svg>
}

function StatusBadge({ status }: { status: ServiceHealth }) {
  return <span className={`status-badge ${status}`}><i />{healthLabel[status]}</span>
}

function trapDialogTab(event: KeyboardEvent, dialog: HTMLElement) {
  if (event.key !== 'Tab') return

  const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )).filter((element) => element.getClientRects().length > 0)
  if (focusable.length === 0) {
    event.preventDefault()
    dialog.focus()
    return
  }

  const first = focusable[0]
  const last = focusable[focusable.length - 1]
  const activeElement = document.activeElement
  if (event.shiftKey && (activeElement === first || !dialog.contains(activeElement))) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && (activeElement === last || !dialog.contains(activeElement))) {
    event.preventDefault()
    first.focus()
  }
}

function focusElement(element: HTMLElement | null) {
  if (!element?.isConnected || element.matches(':disabled, [aria-disabled="true"]')) return false
  element.focus()
  return document.activeElement === element
}

function App() {
  const [nodes, setNodes] = useState<NodeRecord[]>(apiBase ? [] : demoNodes)
  const [selectedId, setSelectedId] = useState(demoNodes[0].id)
  const [view, setView] = useState<View>('overview')
  const [lastRefresh, setLastRefresh] = useState('刚刚更新')
  const [cloudStatus, setCloudStatus] = useState<'connected' | 'disconnected'>(apiBase ? 'disconnected' : 'connected')
  const [pollToken, setPollToken] = useState(0)
  const [query, setQuery] = useState('')
  const [expandedNodeId, setExpandedNodeId] = useState<string | null>(null)
  const [pendingAction, setPendingAction] = useState<RestartTarget | null>(null)
  const [runningActions, setRunningActions] = useState<Record<string, boolean>>({})
  const [operationLog, setOperationLog] = useState<OperationRecord[]>([])
  const [operationNotice, setOperationNotice] = useState<{ state: 'running' | 'success'; text: string } | null>(null)
  const [workflowMode, setWorkflowMode] = useState<'status' | 'control'>('status')
  const [controlCanvasOpened, setControlCanvasOpened] = useState(false)
  const [insightStatus, setInsightStatus] = useState<Record<string, AiStatus>>({})
  const [aiRefreshToken, setAiRefreshToken] = useState(0)
  const [petMemory, setPetMemory] = useState<PetMemory>(() => {
    try {
      return parsePetMemory(window.localStorage.getItem(petStorageKey))
    } catch {
      return parsePetMemory(null)
    }
  })
  const focusNodeSearchOnViewChange = useRef(false)
  const nodeDetailsDialogRef = useRef<HTMLElement | null>(null)
  const nodeDetailsCloseButtonRef = useRef<HTMLButtonElement | null>(null)
  const nodeDetailsTriggerRef = useRef<HTMLElement | null>(null)
  const restartDialogRef = useRef<HTMLElement | null>(null)
  const restartCancelButtonRef = useRef<HTMLButtonElement | null>(null)
  const restartTriggerRef = useRef<HTMLElement | null>(null)
  const refreshTimerRef = useRef<number | null>(null)
  const selected = nodes.find((node) => node.id === selectedId) ?? nodes[0] ?? demoNodes[0]
  const expandedNode = nodes.find((node) => node.id === expandedNodeId) ?? null
  const filteredNodes = useMemo(() => nodes.filter((node) => `${node.id} ${node.name} ${node.location}`.toLowerCase().includes(query.toLowerCase())), [nodes, query])

  useEffect(() => {
    if (!pendingAction) {
      const restored = focusElement(restartTriggerRef.current)
      restartTriggerRef.current = null
      if (!restored && expandedNodeId) focusElement(nodeDetailsCloseButtonRef.current)
      return
    }

    restartCancelButtonRef.current?.focus()
    const handleKeyDown = (event: KeyboardEvent) => {
      const dialog = restartDialogRef.current
      if (!dialog) return

      if (event.key === 'Escape') {
        event.preventDefault()
        setPendingAction(null)
        return
      }
      trapDialogTab(event, dialog)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [pendingAction, expandedNodeId])

  useEffect(() => {
    if (!expandedNodeId) {
      focusElement(nodeDetailsTriggerRef.current)
      nodeDetailsTriggerRef.current = null
      return
    }

    nodeDetailsCloseButtonRef.current?.focus()
  }, [expandedNodeId])

  useEffect(() => {
    if (!expandedNodeId || pendingAction) return
    const handleKeyDown = (event: KeyboardEvent) => {
      const dialog = nodeDetailsDialogRef.current
      if (!dialog) return
      if (event.key === 'Escape') {
        event.preventDefault()
        setExpandedNodeId(null)
        return
      }
      trapDialogTab(event, dialog)
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [expandedNodeId, pendingAction])

  useEffect(() => () => {
    if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current)
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem(petStorageKey, JSON.stringify(petMemory))
    } catch {
      // Ignore private-mode storage failures; the pet still works in memory.
    }
  }, [petMemory])

  useEffect(() => {
    if (!apiBase) return
    let active = true
    const load = async () => {
      try {
        const nextNodes = await fetchLiveNodes(`${apiBase}/api/nodes`)
        if (!active) return
        setNodes(nextNodes)
        setCloudStatus('connected')
        setLastRefresh(`更新于 ${new Date().toLocaleTimeString('zh-CN')}`)
        setSelectedId((current) => nextNodes.some((node) => node.id === current) ? current : nextNodes[0]?.id ?? '')
      } catch {
        if (active) setCloudStatus('disconnected')
      }
    }
    void load()
    const timer = window.setInterval(() => void load(), 5000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [pollToken])

  const refresh = () => {
    if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current)
    setLastRefresh('刚刚更新')
    if (apiBase) setPollToken((token) => token + 1)
    refreshTimerRef.current = window.setTimeout(() => {
      if (!apiBase) setLastRefresh('约 1 分钟前')
      refreshTimerRef.current = null
    }, 60000)
  }

  const startRestartDemo = (target: RestartTarget) => {
    const key = `${target.nodeId}:${target.service}`
    const id = `${key}:${Date.now()}`
    const time = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' }).format(new Date())
    const record: OperationRecord = { ...target, id, serviceName: serviceLabels[target.service], time, state: 'running' }

    setPendingAction(null)
    setRunningActions((current) => ({ ...current, [key]: true }))
    setOperationLog((current) => [record, ...current].slice(0, 8))
    setOperationNotice({ state: 'running', text: `正在模拟重启 ${target.nodeName} · ${record.serviceName}…` })

    window.setTimeout(() => {
      setRunningActions((current) => {
        const next = { ...current }
        delete next[key]
        return next
      })
      setOperationLog((current) => current.map((item) => item.id === id ? { ...item, state: 'success' } : item))
      setOperationNotice({ state: 'success', text: `模拟完成：${target.nodeName} · ${record.serviceName}。没有连接或影响真实设备。` })
    }, 1400)
  }

  const requestRestart = useCallback((node: { id: string; name: string }, service: ServiceKey, trigger: HTMLButtonElement) => {
    restartTriggerRef.current = trigger
    setPendingAction({ nodeId: node.id, nodeName: node.name, service })
  }, [])

  const openNodeDetails = useCallback((node: { id: string }, trigger: HTMLElement) => {
    nodeDetailsTriggerRef.current = trigger.closest<HTMLElement>('.react-flow__node') ?? trigger
    setSelectedId(node.id)
    setExpandedNodeId(node.id)
  }, [])

  const runAiDecision = (decision: AiDecision) => {
    if (decision.action === 'restart-service' && decision.service) {
      const node = nodes.find((item) => item.id === decision.nodeId)
      if (node) {
        restartTriggerRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        setPendingAction({ nodeId: node.id, nodeName: node.name, service: decision.service })
      }
      return
    }
    if (decision.action === 'retry' && decision.service === 'vpn') {
      setOperationNotice({ state: 'success', text: `AI 建议已记录：${decision.nodeName} · 人工重连 OpenConnect VPN` })
      return
    }
    setOperationNotice({ state: 'success', text: `AI 建议已记录：${decision.nodeName} · ${decision.label}` })
  }

  useEffect(() => {
    if (view !== 'nodes' || !focusNodeSearchOnViewChange.current) return
    focusNodeSearchOnViewChange.current = false
    document.getElementById('node-search')?.focus()
  }, [view])

  const openNodeSearch = () => {
    if (view === 'nodes') {
      document.getElementById('node-search')?.focus()
      return
    }
    focusNodeSearchOnViewChange.current = true
    setView('nodes')
  }

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex = currentIndex
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % navItems.length
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + navItems.length) % navItems.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = navItems.length - 1
    else return

    event.preventDefault()
    const nextTab = navItems[nextIndex]
    setView(nextTab.id)
    document.getElementById(`workspace-tab-${nextTab.id}`)?.focus()
  }

  const onlineCount = nodes.filter((node) => node.health !== 'offline').length
  const runningServiceCount = nodes.reduce((count, node) => count + [node.pi, node.docker, node.vpn].filter((status) => status !== 'offline' && status !== 'unknown').length, 0)
  const onlineNodeList = nodes.filter((node) => node.health !== 'offline')
  const averageLatency = onlineNodeList.length
    ? Math.round(onlineNodeList.reduce((sum, node) => sum + node.latency, 0) / onlineNodeList.length)
    : 0
  const stutterRiskCount = nodes.filter((node) => stutterLevel(node) === 'risk').length
  const visibleEvents = useMemo(() => apiBase
    ? events.filter((event) => nodes.some((node) => node.id === event.node))
    : events, [nodes])
  const canvasEvents = useMemo(() => visibleEvents.map((event) => ({ nodeId: event.node, nodeName: nodes.find((node) => node.id === event.node)?.name ?? event.node, title: event.title, detail: event.detail, time: event.time, tone: event.tone })), [nodes, visibleEvents])
  const aiInsights: AiInsight[] = useMemo(() => analyzeNodeSnapshot(nodes, canvasEvents).map((insight) => ({ ...insight, status: insightStatus[insight.id] ?? 'open' })), [aiRefreshToken, insightStatus, nodes, canvasEvents])
  const aiDecisions = useMemo(() => planAiHandling(aiInsights, operationLog), [aiInsights, operationLog])
  const aiSummary = useMemo(() => summarizeAiOps(aiInsights, aiDecisions), [aiInsights, aiDecisions])
  const nodeNames = useMemo(() => Object.fromEntries(nodes.map((node) => [node.id, node.name])), [nodes])
  const navItems: { id: View; label: string; icon: string; count?: number }[] = [
    { id: 'overview', label: '工作台', icon: 'flow' },
    { id: 'nodes', label: '节点管理', icon: 'nodes' },
    { id: 'alerts', label: '告警记录', icon: 'bell', count: visibleEvents.length },
    { id: 'ai', label: 'AI 运维助手', icon: 'shield', count: aiSummary.critical + aiSummary.warning },
  ]
  const canvasOperations = useMemo(() => operationLog.map((operation) => ({ nodeId: operation.nodeId, nodeName: operation.nodeName, serviceName: operation.serviceName, time: operation.time, state: operation.state })), [operationLog])

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark"><span /><span /><span /></div>
          <div><strong>NodeFlow</strong><small>节点运行工作台</small></div>
        </div>

        <div className="workspace-switcher">
          <div className="workspace-avatar">NF</div>
          <div className="workspace-copy"><span>我的工作区</span><strong>个人节点集群</strong></div>
          <Icon name="down" size={15} />
        </div>

        <div className="side-nodes-head"><span>我的节点</span><span className="side-total">{nodes.length}</span></div>
        <div className="side-node-list">
          {nodes.map((node, index) => (
            <button key={node.id} className={`side-node ${selectedId === node.id ? 'selected' : ''}`} onClick={() => { setSelectedId(node.id); setView('overview') }}>
              <span className={`node-dot ${node.health}`} />
              <span className="side-node-copy"><strong>{node.name}</strong><small>{node.id}</small></span>
              <span className="node-index">0{index + 1}</span>
            </button>
          ))}
        </div>

          <div className="sidebar-bottom">
          <div className="sidebar-agent"><span className="agent-orb"><Icon name="shield" size={15} /></span><div><strong>采集器接入</strong><small>{!apiBase ? '演示模式' : cloudStatus === 'connected' ? '云端已连接' : '云端连接中断'}</small></div><span className={`agent-dot ${apiBase ? cloudStatus : ''}`} /></div>
          <button className="nav-item settings-item" onClick={() => setView('nodes')}><Icon name="settings" size={18} /><span>工作区设置</span></button>
          <div className="user-profile"><div className="user-avatar">C</div><div><strong>管理员</strong><small>个人工作区</small></div><Icon name="more" size={17} /></div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>个人节点集群</span><Icon name="chevron" size={14} /><strong>{view === 'overview' ? '工作台' : view === 'nodes' ? '节点管理' : view === 'alerts' ? '告警记录' : 'AI 运维助手'}</strong></div>
          <div className="topbar-actions">
            <span className={`demo-pill ${apiBase ? cloudStatus : ''}`}><span />{!apiBase ? '演示模式' : cloudStatus === 'connected' ? '实时连接' : '云端中断'}</span>
            <button className={`icon-button pet-toggle ${petMemory.visible ? 'active' : ''}`} aria-label={petMemory.visible ? '隐藏电子宠物' : '显示电子宠物'} aria-pressed={petMemory.visible} title={petMemory.visible ? '隐藏电子宠物' : '显示电子宠物'} onClick={() => setPetMemory((current) => ({ ...current, visible: !current.visible }))}><Icon name="pet" /></button>
            <button className="icon-button" aria-label="搜索节点" onClick={openNodeSearch}><Icon name="search" /></button>
            <button className="icon-button notice-button" aria-label="查看告警" onClick={() => setView('alerts')}><Icon name="bell" /><i /></button>
            <span className="topbar-divider" />
            <div className="top-user"><div className="user-avatar small">C</div><span>陈嘉旭</span><Icon name="down" size={14} /></div>
          </div>
        </header>

        <div className="workspace-tabbar">
          <div className="workspace-tabbar-inner">
            <div className="workspace-tablist" role="tablist" aria-label="工作区页面">
              {navItems.map((item, index) => (
                <button
                  key={item.id}
                  id={`workspace-tab-${item.id}`}
                  type="button"
                  role="tab"
                  aria-selected={view === item.id}
                  aria-controls="workspace-tab-panel"
                  aria-label={item.count ? `${item.label}，${item.count} ${item.id === 'ai' ? '项待处理' : '条告警'}` : item.label}
                  tabIndex={view === item.id ? 0 : -1}
                  className={`workspace-tab ${view === item.id ? 'active' : ''}`}
                  onClick={() => setView(item.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                >
                  <Icon name={item.icon} size={16} />
                  <span>{item.label}</span>
                  {item.count ? <span className="workspace-tab-count" aria-hidden="true">{item.count}</span> : null}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className={`page-content ${view === 'overview' ? 'workbench-content' : ''}`}>
          {view !== 'overview' && view !== 'ai' && <div className="demo-notice"><span className="notice-symbol">i</span><span><strong>{apiBase ? '实时数据' : '原型演示'}</strong> {apiBase ? '节点状态来自云端 API，每 5 秒自动刷新。' : '当前显示模拟节点数据；接入各电脑上的 NodeFlow 采集器后，这里会展示实时状态。'}</span><button onClick={(event) => event.currentTarget.parentElement?.remove()} aria-label="关闭提示">×</button></div>}
          {operationNotice && <div className={`operation-toast ${operationNotice.state}`} role="status" aria-live="polite"><span>{operationNotice.state === 'running' ? '◌' : '✓'}</span><span>{operationNotice.text}</span><button onClick={() => setOperationNotice(null)} aria-label="关闭操作提示">×</button></div>}

          <div id="workspace-tab-panel" className="workspace-tab-panel" role="tabpanel" tabIndex={0} aria-labelledby={`workspace-tab-${view}`}>
          {view === 'overview' && <section className="workbench-screen" aria-label="集群运行树状工作流">
            <div className="workbench-screen-toolbar">
              <div className="workbench-screen-title"><span className="workbench-screen-eyebrow">NODEFLOW WORKBENCH · {nodes.length} COMPUTERS</span><h1>集群运行树</h1><p>{onlineCount} / {nodes.length} 台在线 · {runningServiceCount} 个服务已响应 · 平均延迟 {averageLatency} ms</p></div>
              <div className="workbench-screen-actions">
                <div className="workbench-mode-switch" role="tablist" aria-label="画布工作流">
                  <button type="button" role="tab" aria-selected={workflowMode === 'status'} className={workflowMode === 'status' ? 'active' : ''} onClick={() => setWorkflowMode('status')}>运行状态</button>
                  <button type="button" role="tab" aria-selected={workflowMode === 'control'} className={workflowMode === 'control' ? 'active' : ''} onClick={() => { setControlCanvasOpened(true); setWorkflowMode('control') }}>远程控制链路</button>
                </div>
                <span className="workbench-refresh-label"><i />{lastRefresh}</span>
                <button className="workbench-toolbar-button" onClick={refresh}><Icon name="refresh" size={15} />刷新</button>
                <button className="workbench-toolbar-button primary" onClick={() => setView('nodes')}><Icon name="nodes" size={15} />节点</button>
              </div>
            </div>
            <div className="workbench-screen-canvas">
              <div className={workflowMode === 'status' ? 'workbench-flow-visible' : 'workbench-flow-hidden'}>
                <WorkbenchCanvas
                  records={nodes}
                  selectedId={selected.id}
                  events={canvasEvents}
                  operations={canvasOperations}
                  runningActions={runningActions}
                  onSelect={setSelectedId}
                  onOpenNode={openNodeDetails}
                  onRestart={requestRestart}
                />
              </div>
              {controlCanvasOpened && <div className={workflowMode === 'control' ? 'workbench-flow-visible' : 'workbench-flow-hidden'}><RemoteControlCanvas targetNodeName={selected.name} /></div>}
            </div>
          </section>}

          {view === 'nodes' && <>
            <section className="page-heading"><div><div className="eyebrow">INVENTORY <span>·</span> {nodes.length} NODES</div><h1>节点管理</h1><p>管理已登记的电脑，查看每台设备的连接和运行状态。</p></div><button className="button primary add-button" onClick={() => window.alert('节点采集器接入将在下一步实现。')}><span className="plus-sign">+</span>添加节点</button></section>
            <div className="inventory-toolbar"><label className="search-field"><Icon name="search" size={17} /><input id="node-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索节点名称、编号或位置" /></label><span className="toolbar-note"><span className="live-pulse" />{nodes.length} 台设备 · 演示数据</span></div>
            <section className="panel inventory-panel"><div className="table-wrap"><table className="data-table"><thead><tr><th>节点</th><th>连接状态</th><th>Pi Node</th><th>Docker</th><th>OpenConnect</th><th>CPU / 内存</th><th>网络延迟</th><th /></tr></thead><tbody>{filteredNodes.map((node) => <tr key={node.id} onClick={() => { setSelectedId(node.id); setView('overview') }}><td><button type="button" className="node-cell" aria-label={`打开节点详情：${node.name}`} style={{ background: 'transparent', border: 0, color: 'inherit', cursor: 'pointer', font: 'inherit', padding: 0, textAlign: 'left', width: '100%' }}><span className={`node-avatar ${node.health}`}><Icon name="nodes" size={17} /></span><span><strong>{node.name}</strong><small>{node.id} · {node.location}</small></span></button></td><td><StatusBadge status={node.health} /></td><td><StatusBadge status={node.pi} /></td><td><StatusBadge status={node.docker} /></td><td><StatusBadge status={node.vpn} /></td><td><span className="table-metric">{node.health === 'offline' ? '—' : `${node.cpu}% / ${node.memory}%`}</span></td><td><span className="table-metric">{node.health === 'offline' ? '—' : `${node.latency} ms`}</span></td><td><Icon name="chevron" size={15} /></td></tr>)}</tbody></table>{filteredNodes.length === 0 && <div className="empty-search">没有找到匹配的节点</div>}</div><div className="table-footer">显示 <strong>{filteredNodes.length}</strong> 台节点<span>最后更新：刚刚</span></div></section>
            <div className="collector-callout"><span className="callout-icon"><Icon name="terminal" size={19} /></span><div><strong>还没有电脑连接到工作台</strong><p>当前列表用于演示界面。下一步接入轻量采集器后，就能获取 Pi Node、Docker、OpenConnect 和主机指标的实时状态。</p></div><button className="text-link" onClick={() => window.alert('采集器安装指引将在下一步实现。')}>查看接入方式 <Icon name="chevron" size={14} /></button></div>
          </>}

          {view === 'alerts' && <>
            <section className="page-heading"><div><div className="eyebrow">EVENT CENTER <span>·</span> {visibleEvents.length} OPEN</div><h1>告警记录</h1><p>集中查看节点离线、服务异常和网络卡顿迹象。</p></div><button className="button secondary" onClick={refresh}><Icon name="refresh" size={16} />刷新列表</button></section>
            <div className="alert-summary"><div><span className="alert-summary-icon warning"><Icon name="alert" size={18} /></span><strong>{visibleEvents.length}</strong><span>待处理</span></div><div><span className="alert-summary-icon offline"><Icon name="signal" size={18} /></span><strong>{visibleEvents.filter((event) => event.tone === 'offline').length}</strong><span>节点离线</span></div><div><span className="alert-summary-icon blue"><Icon name="signal" size={18} /></span><strong>{stutterRiskCount}</strong><span>疑似卡顿</span></div><span className="alert-filter">最近 24 小时 <Icon name="down" size={14} /></span></div>
            <section className="panel alerts-list-panel"><EventTable events={visibleEvents} /></section>
          </>}

          {view === 'ai' && <AiOpsPanel
            insights={aiInsights}
            decisions={aiDecisions}
            summary={aiSummary}
            onAcknowledge={(id) => setInsightStatus((current) => ({ ...current, [id]: 'acknowledged' }))}
            onResolve={(id) => setInsightStatus((current) => ({ ...current, [id]: 'resolved' }))}
            onRunDecision={runAiDecision}
            onRefresh={() => { setInsightStatus({}); setAiRefreshToken((token) => token + 1); refresh() }}
          />}

          {view !== 'overview' && <footer className="page-footer"><span>NodeFlow <span className="footer-dot">·</span> 节点运行工作台</span><span>工作台原型 <span className="footer-dot">·</span> 数据为演示用途</span></footer>}
          </div>
        </div>
      </main>
      {petMemory.visible && <FloatingPet
        insights={aiInsights}
        decisions={aiDecisions}
        summary={aiSummary}
        nodeNames={nodeNames}
        nodes={nodes}
        memory={petMemory}
        onMemoryChange={setPetMemory}
        onFocusNode={(nodeId) => { setSelectedId(nodeId); setView('overview') }}
        onRunDecision={runAiDecision}
        onAcknowledge={(id) => setInsightStatus((current) => ({ ...current, [id]: 'acknowledged' }))}
        onResolve={(id) => setInsightStatus((current) => ({ ...current, [id]: 'resolved' }))}
        onOpenView={(nextView) => setView(nextView)}
        onOpenAiView={() => setView('ai')}
        onOpenWorkbench={() => setView('overview')}
      />}
      {expandedNode && <div className="node-details-backdrop" onClick={(event) => { if (event.target === event.currentTarget) setExpandedNodeId(null) }}>
        <section ref={nodeDetailsDialogRef} className="node-details-dialog" role="dialog" aria-modal={pendingAction ? undefined : true} aria-labelledby="node-details-title" inert={Boolean(pendingAction)} tabIndex={-1}>
          <button ref={nodeDetailsCloseButtonRef} type="button" className="operation-dialog-close node-details-dialog-close" onClick={() => setExpandedNodeId(null)} aria-label="关闭节点详情">×</button>
          <NodeDetailsCard
            node={expandedNode}
            runningActions={runningActions}
            onRestart={requestRestart}
            className="node-details-dialog-card"
            titleId="node-details-title"
          />
        </section>
      </div>}
      {pendingAction && <div className="operation-dialog-backdrop" onClick={(event) => { if (event.target === event.currentTarget) setPendingAction(null) }}><section ref={restartDialogRef} className="operation-dialog" role="dialog" aria-modal="true" aria-labelledby="restart-dialog-title" aria-describedby="restart-dialog-description" tabIndex={-1}><div className="operation-dialog-head"><div className="operation-dialog-heading"><span className="operation-dialog-icon" aria-hidden="true">↻</span><div className="operation-dialog-copy"><h2 id="restart-dialog-title">确认模拟重启</h2><p className="operation-dialog-target"><span>{pendingAction.nodeName}</span><span aria-hidden="true">·</span><span>{serviceLabels[pendingAction.service]}</span></p></div></div><button className="operation-dialog-close" onClick={() => setPendingAction(null)} aria-label="关闭确认框">×</button></div><div className="operation-dialog-content"><p className="operation-dialog-body" id="restart-dialog-description">本次只在工作台中演示操作流程，不会连接采集器、发送命令或影响真实设备。</p><div className="operation-warning"><strong>真实接入后的影响范围</strong><span>{serviceImpacts[pendingAction.service]}</span></div></div><div className="operation-dialog-actions"><button ref={restartCancelButtonRef} className="button secondary" onClick={() => setPendingAction(null)}>取消</button><button className="button primary" onClick={() => startRestartDemo(pendingAction)}>模拟重启</button></div></section></div>}
    </div>
  )
}

type DemoEvent = (typeof events)[number]

function EventTable({ events }: { events: DemoEvent[] }) {
  const shownEvents = events
  return <div className="table-wrap"><table className="data-table event-table"><thead><tr><th>事件</th><th>节点</th><th>发生时间</th><th>级别</th><th /></tr></thead><tbody>{shownEvents.map((event) => <tr key={`${event.node}-${event.time}`}><td><div className="event-cell"><span className={`event-icon ${event.tone}`}><Icon name={event.tone === 'offline' ? 'signal' : 'alert'} size={15} /></span><span><strong>{event.title}</strong><small>{event.detail}</small></span></div></td><td><span className="event-node">{event.node}</span></td><td><span className="event-time">今天 {event.time}</span></td><td><StatusBadge status={event.tone} /></td><td><Icon name="chevron" size={15} /></td></tr>)}</tbody></table></div>
}

function stutterLevel(node: NodeRecord) {
  if (node.health === 'offline') return 'unknown'
  return node.latency > 100 || node.loss > 3 || node.cpu >= 85 ? 'risk' : node.latency > 70 || node.jitter > 20 || node.cpu >= 75 ? 'watch' : 'good'
}

export default App
