import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { AiDecision, AiInsight, AiOpsSummary } from './aiOps'
import { applyPetAction, clamp, clampPetPosition, defaultPetPosition, derivePetState, petShortName, tickPetMemory, type PetMemory, type PetMood, type PetSkin, type PetState } from './aiPet'
import {
  buildAiPetContext,
  fetchPublicAiConfig,
  hasStoredAiSettings,
  loadAiSettings,
  saveAiSettings,
  validateAiSettings,
  type AiChatMessage,
  type AiNodeContext,
  type AiReasoningEffort,
  type AiSettings,
  type PublicAiConfig,
} from './aiClient'
import {
  planLocalAgentTask,
  runPetAgent,
  shouldRouteToAgent,
  type AgentView,
  type PetAgentEnvironment,
} from './petAgent'
import { respondToPetChat, type PetChatEffect } from './petChat'
import PetMindMap, { type PetMindMapMessage } from './PetMindMap'
import './floating-pet.css'

export type FloatingPetProps = {
  insights: AiInsight[]
  decisions: AiDecision[]
  summary: AiOpsSummary
  nodeNames: Record<string, string>
  nodes: AiNodeContext[]
  memory: PetMemory
  onMemoryChange: (memory: PetMemory) => void
  onFocusNode: (nodeId: string) => void
  onRunDecision: (decision: AiDecision) => void
  onAcknowledge: (id: string) => void
  onResolve: (id: string) => void
  onOpenView: (view: AgentView) => void
  onOpenAiView: () => void
  onOpenWorkbench: () => void
}

const reasoningLabels: Record<AiReasoningEffort, string> = {
  off: '关闭',
  low: '低',
  medium: '中',
  high: '高',
}

function errorMessage(error: unknown) {
  if (error instanceof Error && error.name !== 'AbortError') {
    if (/failed to fetch|networkerror|load failed/i.test(error.message)) return '无法连接本地 AI 代理'
    return error.message
  }
  return '网络连接失败'
}

function waitForAgentState() {
  return new Promise<void>((resolve) => window.setTimeout(resolve, 0))
}

function PetFace({ mood, skin }: { mood: PetMood; skin: PetSkin }) {
  if (skin === 'codex') {
    return (
      <div className={`floating-pet-body skin-codex mood-${mood}`}>
        <figure className="codex-pet-flip">
        <svg className="codex-pet" viewBox="0 0 100 112" aria-hidden="true">
          <defs>
            <linearGradient id="codex-pet-grad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#9fd0ff" />
              <stop offset="0.55" stopColor="#4f8ef0" />
              <stop offset="1" stopColor="#2e66d8" />
            </linearGradient>
          </defs>
          <g className="cx-feet">
            <ellipse cx="36" cy="103" rx="10.5" ry="6" />
            <ellipse cx="64" cy="103" rx="10.5" ry="6" />
          </g>
          <path className="cx-body" d="M50 12C77 12 91 35 91 58c0 25-15 44-41 44S9 83 9 58C9 35 23 12 50 12Z" />
          <ellipse className="cx-belly" cx="50" cy="74" rx="25" ry="22" />
          <g className="cx-arms">
            <ellipse cx="9.5" cy="60" rx="5" ry="7.5" />
            <ellipse cx="90.5" cy="60" rx="5" ry="7.5" />
          </g>
          <g className="cx-eyes">
            <circle className="cx-iris" cx="34" cy="45" r="6" />
            <circle className="cx-iris" cx="66" cy="45" r="6" />
            <circle className="cx-spark" cx="36" cy="43" r="2" />
            <circle className="cx-spark" cx="68" cy="43" r="2" />
          </g>
          <g className="cx-brows cx-brows-worried">
            <path d="M26 37Q31 35.5 37 32" />
            <path d="M74 37Q69 35.5 63 32" />
          </g>
          <g className="cx-brows cx-brows-alert">
            <path d="M25 32Q31 33.5 37 37" />
            <path d="M75 32Q69 33.5 63 37" />
          </g>
          <path className="cx-mouth cx-mouth-smile" d="M44 56q6 5.5 12 0" />
          <circle className="cx-mouth cx-mouth-worried" cx="50" cy="58.5" r="2.4" />
          <circle className="cx-mouth cx-mouth-alert" cx="50" cy="58.5" r="3.6" />
          <g className="cx-badge">
            <circle cx="50" cy="74" r="13.5" />
            <path
              className="cx-knot"
              d="M50 64.5A9.5 9.5 0 0 1 58.24 78.75M41.76 78.75A9.5 9.5 0 0 1 50 83.5M50 83.5A9.5 9.5 0 0 1 41.76 69.25"
            />
          </g>
          <g className="codex-antenna">
            <rect x="48.7" y="1.5" width="2.6" height="10" rx="1.3" />
            <circle className="cx-tip" cx="50" cy="4.5" r="3" />
          </g>
          <g className="cx-alertmark">
            <rect x="78" y="10" width="7" height="14" rx="3.5" />
            <circle cx="81.5" cy="30" r="3" />
          </g>
        </svg>
        </figure>
      </div>
    )
  }
  if (skin === 'dewey') {
    return (
      <div className={`floating-pet-body skin-dewey mood-${mood}`}>
        <span className="dewey-tuft" />
        <span className="dewey-eye left" />
        <span className="dewey-eye right" />
        <span className="dewey-beak" />
      </div>
    )
  }
  if (skin === 'fireball') {
    return (
      <div className={`floating-pet-body skin-fireball mood-${mood}`}>
        <span className="fireball-flame" />
        <span className="fireball-eye left" />
        <span className="fireball-eye right" />
        <span className="fireball-mouth" />
      </div>
    )
  }
  return (
    <div className={`floating-pet-body skin-nova mood-${mood}`}>
      <span className="floating-pet-ear left" />
      <span className="floating-pet-ear right" />
      <span className="floating-pet-face">
        <span className="floating-pet-eye left" />
        <span className="floating-pet-eye right" />
        <span className="floating-pet-cheek left" />
        <span className="floating-pet-cheek right" />
        <span className="floating-pet-mouth" />
      </span>
      <span className="floating-pet-badge">AI</span>
    </div>
  )
}

export default function FloatingPet({
  insights,
  decisions,
  summary,
  nodeNames,
  nodes,
  memory,
  onMemoryChange,
  onFocusNode,
  onRunDecision,
  onAcknowledge,
  onResolve,
  onOpenView,
  onOpenAiView,
  onOpenWorkbench,
}: FloatingPetProps) {
  const [panelOpen, setPanelOpen] = useState(false)
  const [speech, setSpeech] = useState<string | null>(null)
  const [position, setPosition] = useState(() => memory.x !== null && memory.y !== null ? clampPetPosition(memory.x, memory.y) : defaultPetPosition())
  const [wanderOffset, setWanderOffset] = useState({ x: 0, y: 0 })
  const [walking, setWalking] = useState(false)
  const [sleeping, setSleeping] = useState(false)
  const [activityTick, setActivityTick] = useState(0)
  const [facing, setFacing] = useState<'left' | 'right'>('left')
  const [chatDraft, setChatDraft] = useState('')
  const [chatBusy, setChatBusy] = useState(false)
  const [agentProgress, setAgentProgress] = useState<string | null>(null)
  const [aiSettings, setAiSettings] = useState<AiSettings>(() => loadAiSettings())
  const [aiSettingsDraft, setAiSettingsDraft] = useState<AiSettings>(() => loadAiSettings())
  const [publicAiConfig, setPublicAiConfig] = useState<PublicAiConfig | null>(null)
  const [serverConfigLoading, setServerConfigLoading] = useState(true)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsError, setSettingsError] = useState('')
  const [chatLog, setChatLog] = useState<PetMindMapMessage[]>(() => [{
    role: 'pet',
    text: `${derivePetState(insights, summary, memory, nodeNames).speech} 直接和我聊天就行，我能多步巡检、排查节点，比如「全面巡检」或「深圳怎么了」。`,
    context: false,
  }])
  const [squashing, setSquashing] = useState(false)
  const dragRef = useRef<{ pointerId: number; offsetX: number; offsetY: number; x: number; y: number; moved: boolean; samples: { x: number; y: number; t: number }[] } | null>(null)
  const flightRef = useRef<number | null>(null)
  const squashTimerRef = useRef<number | null>(null)
  const memoryRef = useRef(memory)
  const insightsRef = useRef(insights)
  const decisionsRef = useRef(decisions)
  const summaryRef = useRef(summary)
  const nodeNamesRef = useRef(nodeNames)
  const nodesRef = useRef(nodes)
  const callbacksRef = useRef({ onFocusNode, onRunDecision, onAcknowledge, onResolve, onOpenView, onOpenAiView, onOpenWorkbench })
  const settingsDirtyRef = useRef(false)
  const chatBusyRef = useRef(false)
  const requestSeqRef = useRef(0)
  const chatAbortRef = useRef<AbortController | null>(null)
  const offsetRef = useRef({ x: 0, y: 0 })
  const facingRef = useRef<'left' | 'right'>('left')
  const prevAlertCountRef = useRef<number | null>(null)
  const setFacingDir = (direction: 'left' | 'right') => {
    facingRef.current = direction
    setFacing(direction)
  }
  const activeInsights = insights.filter((insight) => insight.status !== 'resolved')
  const state: PetState = derivePetState(insights, summary, memory, nodeNames)
  const panelOnLeft = position.x > window.innerWidth / 2
  const currentPetName = petShortName(memory.skin)
  const hasServerKey = Boolean(publicAiConfig?.hasServerKey)
  const aiConfigured = hasServerKey || Boolean(aiSettings.apiKey.trim())
  const updateMemory = useCallback((update: Partial<PetMemory> | ((current: PetMemory) => PetMemory)) => {
    const current = memoryRef.current
    const next = typeof update === 'function' ? update(current) : { ...current, ...update }
    memoryRef.current = next
    onMemoryChange(next)
    return next
  }, [onMemoryChange])

  useLayoutEffect(() => {
    memoryRef.current = memory
    insightsRef.current = insights
    decisionsRef.current = decisions
    summaryRef.current = summary
    nodeNamesRef.current = nodeNames
    nodesRef.current = nodes
    callbacksRef.current = { onFocusNode, onRunDecision, onAcknowledge, onResolve, onOpenView, onOpenAiView, onOpenWorkbench }
  }, [memory, insights, decisions, summary, nodeNames, nodes, onFocusNode, onRunDecision, onAcknowledge, onResolve, onOpenView, onOpenAiView, onOpenWorkbench])

  useEffect(() => {
    const timer = window.setInterval(() => {
      const active = insightsRef.current.filter((insight) => insight.status !== 'resolved').length
      const current = memoryRef.current
      const next = tickPetMemory(current, Date.now(), active)
      if (next !== current) updateMemory(next)
    }, 8000)
    return () => window.clearInterval(timer)
  }, [updateMemory])

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    fetchPublicAiConfig(controller.signal)
      .then((config) => {
        if (!active) return
        setPublicAiConfig(config)
        setServerConfigLoading(false)
        if (!hasStoredAiSettings() && !settingsDirtyRef.current) {
          const nextSettings: AiSettings = {
            apiKey: '',
            apiUrl: config.apiUrl,
            model: config.model,
            protocol: config.protocol,
            reasoningEffort: config.reasoningEffort,
          }
          setAiSettings(nextSettings)
          setAiSettingsDraft(nextSettings)
        }
      })
      .catch((error: unknown) => {
        if (!active || (error instanceof Error && error.name === 'AbortError')) return
        setServerConfigLoading(false)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [])

  useEffect(() => {
    if (!speech) return
    const timer = window.setTimeout(() => setSpeech(null), 3400)
    return () => window.clearTimeout(timer)
  }, [speech])

  useEffect(() => () => {
    requestSeqRef.current += 1
    chatAbortRef.current?.abort()
    chatAbortRef.current = null
    chatBusyRef.current = false
    if (squashTimerRef.current !== null) window.clearTimeout(squashTimerRef.current)
  }, [])

  useEffect(() => {
    if (prevAlertCountRef.current === null) {
      prevAlertCountRef.current = activeInsights.length
      return
    }
    if (activeInsights.length > prevAlertCountRef.current) setSleeping(false)
    prevAlertCountRef.current = activeInsights.length
  }, [activeInsights.length])

  useEffect(() => {
    if (sleeping || panelOpen) return
    const timer = window.setTimeout(() => setSleeping(true), 25000)
    return () => window.clearTimeout(timer)
  }, [sleeping, panelOpen, activityTick])

  useEffect(() => {
    if (panelOpen) setSleeping(false)
  }, [panelOpen])

  const wakePet = () => {
    if (sleeping) setSleeping(false)
    setActivityTick((tick) => tick + 1)
  }

  const triggerSquash = () => {
    setSquashing(true)
    if (squashTimerRef.current !== null) window.clearTimeout(squashTimerRef.current)
    squashTimerRef.current = window.setTimeout(() => setSquashing(false), 480)
  }

  const launchFlight = (startX: number, startY: number, vx: number, vy: number) => {
    if (flightRef.current !== null) window.cancelAnimationFrame(flightRef.current)
    const minX = 8
    const minY = 8
    const maxX = Math.max(minX, window.innerWidth - 96 - 8)
    const maxY = Math.max(minY, window.innerHeight - 116 - 8)
    const sim = { x: clamp(startX, minX, maxX), y: clamp(startY, minY, maxY), vx, vy }
    let last = performance.now()
    const started = last
    const BOUNCE = 0.46
    const GRAVITY = 2400
    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 1 / 30)
      last = now
      sim.vy += GRAVITY * dt
      sim.x += sim.vx * dt
      sim.y += sim.vy * dt
      if (sim.x > maxX) {
        sim.x = maxX
        sim.vx = -Math.abs(sim.vx) * BOUNCE
      } else if (sim.x < minX) {
        sim.x = minX
        sim.vx = Math.abs(sim.vx) * BOUNCE
      }
      if (sim.y > maxY) {
        sim.y = maxY
        sim.vy = Math.abs(sim.vy) > 140 ? -Math.abs(sim.vy) * BOUNCE : 0
        sim.vx *= 0.7
      } else if (sim.y < minY) {
        sim.y = minY
        sim.vy = Math.abs(sim.vy) * BOUNCE
      }
      setFacingDir(sim.vx < 0 ? 'left' : 'right')
      setPosition({ x: Math.round(sim.x), y: Math.round(sim.y) })
      const settled = sim.y >= maxY - 1 && Math.abs(sim.vy) < 60 && Math.abs(sim.vx) < 40
      if (settled || now - started > 5000) {
        flightRef.current = null
        triggerSquash()
        commitPosition(clampPetPosition(sim.x, sim.y))
        return
      }
      flightRef.current = window.requestAnimationFrame(step)
    }
    flightRef.current = window.requestAnimationFrame(step)
  }

  useEffect(() => {
    const handleResize = () => setPosition((current) => clampPetPosition(current.x, current.y))
    window.addEventListener('resize', handleResize)
    return () => {
      if (flightRef.current !== null) {
        window.cancelAnimationFrame(flightRef.current)
        flightRef.current = null
      }
      window.removeEventListener('resize', handleResize)
    }
  }, [])

  useEffect(() => {
    if (!memory.wander || panelOpen || sleeping) {
      offsetRef.current = { x: 0, y: 0 }
      setWanderOffset(offsetRef.current)
      setWalking(false)
      return
    }
    const amplitudeX = Math.max(0, Math.min(160, position.x - 16, window.innerWidth - position.x - 110))
    const amplitudeY = Math.max(0, Math.min(80, position.y - 16, window.innerHeight - position.y - 130))
    const pickTarget = () => ({
      x: Math.round((Math.random() * 2 - 1) * Math.max(40, amplitudeX * 0.6)),
      y: Math.round((Math.random() * 2 - 1) * Math.max(20, amplitudeY * 0.5)),
    })
    const walk = { current: { ...offsetRef.current }, target: pickTarget(), until: Date.now() + 4000, t: 0 }
    setWalking(true)
    const restUntil = performance.now() + 2400 + Math.random() * 1400
    let raf = 0
    let last = performance.now()
    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05)
      last = now
      if (now < restUntil) {
        raf = window.requestAnimationFrame(step)
        return
      }
      walk.t += dt
      const dx = walk.target.x - walk.current.x
      const dy = walk.target.y - walk.current.y
      const dist = Math.hypot(dx, dy)
      if (dist < 3 || Date.now() > walk.until) {
        walk.target = pickTarget()
        walk.until = Date.now() + 3800 + Math.random() * 3200
      }
      const speed = Math.min(95, dist * 2.4)
      const nextDx = walk.target.x - walk.current.x
      if (Math.abs(nextDx) > 6) setFacingDir(nextDx < 0 ? 'left' : 'right')
      walk.current.x += (dx / (dist || 1)) * speed * dt
      walk.current.y += (dy / (dist || 1)) * speed * dt
      const bob = Math.abs(Math.sin(walk.t * 7)) * (speed > 1 ? 4 : 0)
      offsetRef.current = { x: Math.round(walk.current.x), y: Math.round(walk.current.y - bob) }
      setWanderOffset(offsetRef.current)
      raf = window.requestAnimationFrame(step)
    }
    raf = window.requestAnimationFrame(step)
    return () => {
      window.cancelAnimationFrame(raf)
      setWalking(false)
    }
  }, [memory.wander, panelOpen, sleeping, position.x, position.y])

  const commitPosition = (next: { x: number; y: number }) => {
    setPosition(next)
    setWanderOffset({ x: 0, y: 0 })
    updateMemory({ x: next.x, y: next.y })
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return
    if (flightRef.current !== null) {
      window.cancelAnimationFrame(flightRef.current)
      flightRef.current = null
    }
    wakePet()
    event.currentTarget.setPointerCapture(event.pointerId)
    const current = clampPetPosition(position.x + wanderOffset.x, position.y + wanderOffset.y)
    setPosition(current)
    offsetRef.current = { x: 0, y: 0 }
    setWanderOffset(offsetRef.current)
    updateMemory({ x: current.x, y: current.y })
    dragRef.current = {
      pointerId: event.pointerId,
      offsetX: event.clientX - current.x,
      offsetY: event.clientY - current.y,
      x: current.x,
      y: current.y,
      moved: false,
      samples: [{ x: current.x, y: current.y, t: event.timeStamp }],
    }
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const next = clampPetPosition(event.clientX - drag.offsetX, event.clientY - drag.offsetY)
    if (Math.abs(next.x - drag.x) > 3 || Math.abs(next.y - drag.y) > 3) drag.moved = true
    drag.x = next.x
    drag.y = next.y
    drag.samples.push({ x: next.x, y: next.y, t: event.timeStamp })
    if (drag.samples.length > 10) drag.samples.shift()
    offsetRef.current = { x: next.x - position.x, y: next.y - position.y }
    setPosition(next)
  }

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    dragRef.current = null
    offsetRef.current = { x: 0, y: 0 }
    setWanderOffset(offsetRef.current)
    wakePet()
    if (drag.moved) {
      const samples = drag.samples
      const lastSample = samples[samples.length - 1] ?? { x: drag.x, y: drag.y, t: event.timeStamp }
      const refSample = [...samples].reverse().find((sample) => lastSample.t - sample.t <= 150) ?? samples[0]
      const dt = Math.max(1, lastSample.t - refSample.t)
      const vx = clamp(((lastSample.x - refSample.x) / dt) * 1000, -2600, 2600)
      const vy = clamp(((lastSample.y - refSample.y) / dt) * 1000, -2600, 2600)
      if (Math.hypot(vx, vy) > 550) {
        launchFlight(drag.x, drag.y, vx, vy)
      } else {
        commitPosition({ x: drag.x, y: drag.y })
      }
    } else {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
      triggerSquash()
      setPanelOpen((open) => !open)
    }
  }

  const runPetEffect = (effect: PetChatEffect | null, source: 'local' | 'ai'): { replyOverride: string | null; invalidMessage: string | null } => {
    if (!effect) return { replyOverride: null, invalidMessage: null }
    const callbacks = callbacksRef.current
    const currentInsights = insightsRef.current
    const activeInsight = (id: string) => currentInsights.find((item) => item.id === id && item.status !== 'resolved')

    if (effect.type === 'action') {
      const actionResult = applyPetAction(memoryRef.current, effect.action, Date.now(), currentInsights, summaryRef.current)
      updateMemory(actionResult.memory)
      triggerSquash()
      return { replyOverride: source === 'local' ? actionResult.message : null, invalidMessage: null }
    }
    if (effect.type === 'skin') {
      updateMemory((current) => ({ ...current, skin: effect.skin }))
      return { replyOverride: null, invalidMessage: null }
    }
    if (effect.type === 'wander') {
      updateMemory((current) => ({ ...current, wander: effect.enabled }))
      return { replyOverride: null, invalidMessage: null }
    }
    if (effect.type === 'open-ai') {
      callbacks.onOpenAiView()
      return { replyOverride: null, invalidMessage: null }
    }
    if (effect.type === 'open-workbench') {
      callbacks.onOpenWorkbench()
      return { replyOverride: null, invalidMessage: null }
    }
    if (effect.type === 'focus-node') {
      const exists = Boolean(nodeNamesRef.current[effect.nodeId]) || currentInsights.some((item) => item.nodeId === effect.nodeId && item.status !== 'resolved')
      if (!exists) return { replyOverride: null, invalidMessage: '目标节点已经不在当前列表中，这次操作没有执行' }
      callbacks.onFocusNode(effect.nodeId)
      return { replyOverride: null, invalidMessage: null }
    }
    if (effect.type === 'acknowledge' || effect.type === 'resolve') {
      const insight = activeInsight(effect.insightId)
      if (!insight || (effect.type === 'acknowledge' && insight.status !== 'open')) {
        return { replyOverride: null, invalidMessage: '这条异常已经处理或不存在，这次操作没有执行' }
      }
      if (effect.type === 'acknowledge') {
        callbacks.onAcknowledge(effect.insightId)
        updateMemory((current) => ({ ...current, acknowledged: current.acknowledged + 1, exp: current.exp + 4, bond: clamp(current.bond + 2, 0, 100) }))
      } else {
        callbacks.onResolve(effect.insightId)
        updateMemory((current) => ({ ...current, resolved: current.resolved + 1, exp: current.exp + 8, bond: clamp(current.bond + 3, 0, 100), energy: Math.max(5, current.energy - 4) }))
      }
      return { replyOverride: null, invalidMessage: null }
    }
    if (effect.type === 'run-decision') {
      const decision = decisionsRef.current.find((item) => item.id === effect.decisionId)
      if (!decision || !activeInsight(decision.insightId)) {
        return { replyOverride: null, invalidMessage: '对应的处理建议已经变化，这次操作没有执行' }
      }
      callbacks.onRunDecision(decision)
      return { replyOverride: null, invalidMessage: null }
    }
    return { replyOverride: null, invalidMessage: null }
  }

  const createAgentContext = () => buildAiPetContext({
    petName: petShortName(memoryRef.current.skin),
    state: derivePetState(insightsRef.current, summaryRef.current, memoryRef.current, nodeNamesRef.current),
    summary: summaryRef.current,
    nodes: nodesRef.current,
    nodeNames: nodeNamesRef.current,
    insights: insightsRef.current,
    decisions: decisionsRef.current,
  })

  const createAgentEnvironment = (): PetAgentEnvironment => ({
    getContext: createAgentContext,
    executeEffect: (effect) => {
      let result: ReturnType<typeof runPetEffect> | undefined
      flushSync(() => {
        result = runPetEffect(effect, 'ai')
      })
      return result!
    },
    openView: (view) => {
      flushSync(() => callbacksRef.current.onOpenView(view))
    },
    waitForState: waitForAgentState,
  })

  const sendChat = async (question?: string) => {
    const text = (question ?? chatDraft).trim()
    if (!text || chatBusyRef.current) return
    wakePet()
    chatBusyRef.current = true
    setChatBusy(true)
    setChatDraft('')
    const history: AiChatMessage[] = chatLog.filter((item) => item.context !== false).map((item) => ({
      role: item.role === 'pet' ? 'assistant' : 'user',
      content: item.text,
    }))
    const allMessages: AiChatMessage[] = [
      ...history,
      { role: 'user', content: text },
    ]
    const messages = allMessages.slice(-12)
    setChatLog((log) => [...log, { role: 'user', text }])
    const controller = new AbortController()
    chatAbortRef.current?.abort()
    chatAbortRef.current = controller
    const requestSeq = requestSeqRef.current + 1
    requestSeqRef.current = requestSeq

    try {
      const localContext = {
        insights: insightsRef.current,
        decisions: decisionsRef.current,
        summary: summaryRef.current,
        memory: memoryRef.current,
        nodeNames: nodeNamesRef.current,
      }
      const localResult = respondToPetChat(text, localContext)
      let reply = localResult.reply
      let effects = localResult.effect ? [localResult.effect] : []
      let steps: string[] | undefined
      let useAgent = false
      let fromRemoteAgent = false

      if (!aiConfigured) {
        const localPlan = planLocalAgentTask(text, { ...localContext, agentContext: createAgentContext() })
        if (localPlan) {
          reply = localPlan.reply
          effects = localPlan.effects
          steps = localPlan.steps
          useAgent = true
        }
      } else if (shouldRouteToAgent(text, localResult)) {
        try {
          setAgentProgress('Agent 正在规划…')
          const agentResult = await runPetAgent({
            messages,
            settings: aiSettings,
            signal: controller.signal,
            environment: createAgentEnvironment(),
            onProgress: (progress) => {
              if (requestSeq === requestSeqRef.current) setAgentProgress(progress)
            },
          })
          if (controller.signal.aborted || requestSeq !== requestSeqRef.current) return
          reply = agentResult.reply
          effects = agentResult.effects
          steps = agentResult.steps.map((step) => step.label)
          useAgent = true
          fromRemoteAgent = true
          if (agentResult.reasoningDegraded) {
            reply += `（当前模型不支持「${reasoningLabels[aiSettings.reasoningEffort]}」思考等级，已自动关闭该参数继续执行。）`
          }
        } catch (error) {
          if (controller.signal.aborted || requestSeq !== requestSeqRef.current) return
          reply = `${localResult.reply}（真实 AI 请求失败，已使用本地回复：${errorMessage(error)}）`
          effects = []
          steps = undefined
        }
      }

      if (requestSeq !== requestSeqRef.current) return
      const invalidMessages: string[] = []
      let replyOverride: string | null = null
      for (const effect of effects) {
        const source = useAgent ? 'ai' : 'local'
        let applied: ReturnType<typeof runPetEffect>
        if (fromRemoteAgent) {
          flushSync(() => {
            applied = runPetEffect(effect, source)
          })
        } else {
          applied = runPetEffect(effect, source)
        }
        if (applied!.replyOverride) replyOverride = applied!.replyOverride
        if (applied!.invalidMessage) invalidMessages.push(applied!.invalidMessage)
        await waitForAgentState()
      }
      let finalReply = replyOverride ?? reply
      if (invalidMessages.length > 0) finalReply = `${finalReply}（${invalidMessages.join('；')}）`
      setChatLog((log) => [...log, { role: 'pet', text: finalReply, steps }])
      setSpeech(finalReply)
    } finally {
      if (requestSeq === requestSeqRef.current) {
        chatBusyRef.current = false
        setChatBusy(false)
        setAgentProgress(null)
        chatAbortRef.current = null
      }
    }
  }

  const openAiSettings = () => {
    setAiSettingsDraft(aiSettings)
    settingsDirtyRef.current = false
    setSettingsError('')
    setSettingsOpen(true)
  }

  const closeAiSettings = () => {
    setSettingsOpen(false)
    setSettingsError('')
  }

  const closePanel = () => {
    setPanelOpen(false)
    closeAiSettings()
  }

  const submitAiSettings = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const validationError = validateAiSettings(aiSettingsDraft)
    if (validationError) {
      setSettingsError(validationError)
      return
    }
    const saved = saveAiSettings(aiSettingsDraft)
    setAiSettings(saved)
    setAiSettingsDraft(saved)
    setSettingsOpen(false)
    setSettingsError('')
    const willUseAi = hasServerKey || Boolean(saved.apiKey)
    setChatLog((log) => [...log, {
      role: 'pet',
      text: willUseAi
        ? `Agent 设置已保存，接下来使用 ${saved.model}（思考等级：${reasoningLabels[saved.reasoningEffort]}）。`
        : 'AI 设置已保存；当前没有配置 Key，继续使用本地对话模式。',
      context: false,
    }])
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      setPanelOpen((open) => !open)
      return
    }
    const step = event.shiftKey ? 24 : 8
    let next: { x: number; y: number } | null = null
    if (event.key === 'ArrowLeft') next = clampPetPosition(position.x - step, position.y)
    else if (event.key === 'ArrowRight') next = clampPetPosition(position.x + step, position.y)
    else if (event.key === 'ArrowUp') next = clampPetPosition(position.x, position.y - step)
    else if (event.key === 'ArrowDown') next = clampPetPosition(position.x, position.y + step)
    if (next) {
      event.preventDefault()
      commitPosition(next)
    }
  }

  return (
    <div className="floating-pet-root" style={{ left: position.x + wanderOffset.x, top: position.y + wanderOffset.y, flexDirection: panelOnLeft ? 'row-reverse' : 'row' }}>
      {panelOpen && (
        <section className="floating-pet-panel" aria-label={`AI 电子宠物 ${currentPetName}`} style={panelOnLeft ? { right: 104, left: 'auto' } : { left: 104, right: 'auto' }}>
          <div className="floating-pet-panel-head">
            {settingsOpen ? (
              <div className="floating-pet-settings-title">
                <button type="button" className="floating-pet-back" onClick={closeAiSettings} aria-label="返回聊天">←</button>
                <div>
                  <strong>AI 设置</strong>
                  <small>{serverConfigLoading ? '读取服务端配置…' : aiConfigured ? '真实 AI 已启用' : '本地对话模式'}</small>
                </div>
              </div>
            ) : (
              <div className="floating-pet-identity">
                <span className={`floating-pet-mood-dot mood-${state.mood}`} aria-hidden="true" />
                <div>
                  <strong>{currentPetName}</strong>
                  <span className="floating-pet-agent-badge" title="可调用工作台工具的多步 Agent">Agent</span>
                  <small>Lv.{state.level} · {state.moodLabel}</small>
                </div>
              </div>
            )}
            <div className="floating-pet-head-actions">
              {!settingsOpen && (
                <button
                  type="button"
                  className="floating-pet-ai-settings-button"
                  onClick={openAiSettings}
                  aria-label="AI 设置"
                  title={aiConfigured ? '真实 AI 已启用' : '本地对话模式'}
                  data-ai-mode={aiConfigured ? 'ai' : 'local'}
                  data-config-loading={serverConfigLoading ? 'true' : 'false'}
                >
                  <span className={aiConfigured ? 'connected' : ''} aria-hidden="true" />
                  AI
                </button>
              )}
              <button type="button" className="floating-pet-close" onClick={closePanel} aria-label="收起宠物面板">×</button>
            </div>
          </div>
          {settingsOpen ? (
            <form className="floating-pet-settings" onSubmit={submitAiSettings} noValidate>
              <div className="floating-pet-settings-status">
                <span className={aiConfigured ? 'connected' : ''}>{aiConfigured ? '真实 AI' : '本地模式'}</span>
                <small>{serverConfigLoading ? '正在读取服务端配置…' : hasServerKey ? '服务端已配置 Key，浏览器 Key 可留空' : aiSettingsDraft.apiKey ? 'Key 仅保存在当前标签页会话' : '未填写 Key 时继续使用本地回复'}</small>
              </div>
              <label className="floating-pet-field">
                <span>API URL</span>
                <input
                  aria-label="API URL"
                  type="url"
                  value={aiSettingsDraft.apiUrl}
                  onChange={(event) => {
                    settingsDirtyRef.current = true
                    setAiSettingsDraft((draft) => ({ ...draft, apiUrl: event.target.value }))
                  }}
                  placeholder="https://api.openai.com/v1"
                  autoComplete="off"
                  spellCheck={false}
                />
                <small>可填 Base URL，也支持完整的 /responses 或 /chat/completions 地址。</small>
              </label>
              <label className="floating-pet-field">
                <span>API Key</span>
                <input
                  aria-label="API Key"
                  type="password"
                  value={aiSettingsDraft.apiKey}
                  onChange={(event) => {
                    settingsDirtyRef.current = true
                    setAiSettingsDraft((draft) => ({ ...draft, apiKey: event.target.value }))
                  }}
                  placeholder={hasServerKey ? '留空则使用服务端 Key' : '输入模型服务 API Key'}
                  autoComplete="off"
                  spellCheck={false}
                />
                <small>仅保存在当前标签页会话，不会写入 localStorage。</small>
              </label>
              <label className="floating-pet-field">
                <span>模型</span>
                <input
                  aria-label="模型"
                  value={aiSettingsDraft.model}
                  onChange={(event) => {
                    settingsDirtyRef.current = true
                    setAiSettingsDraft((draft) => ({ ...draft, model: event.target.value }))
                  }}
                  placeholder="gpt-5-mini"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <div className="floating-pet-field-row">
                <label className="floating-pet-field">
                  <span>接口协议</span>
                  <select
                    aria-label="接口协议"
                    value={aiSettingsDraft.protocol}
                    onChange={(event) => {
                      settingsDirtyRef.current = true
                      setAiSettingsDraft((draft) => ({ ...draft, protocol: event.target.value as AiSettings['protocol'] }))
                    }}
                  >
                    <option value="auto">自动（推荐）</option>
                    <option value="responses">Responses API</option>
                    <option value="chat">Chat Completions</option>
                  </select>
                </label>
                <label className="floating-pet-field">
                  <span>思考等级</span>
                  <select
                    aria-label="思考等级"
                    value={aiSettingsDraft.reasoningEffort}
                    onChange={(event) => {
                      settingsDirtyRef.current = true
                      setAiSettingsDraft((draft) => ({ ...draft, reasoningEffort: event.target.value as AiReasoningEffort }))
                    }}
                  >
                    <option value="off">关闭</option>
                    <option value="low">低</option>
                    <option value="medium">中（推荐）</option>
                    <option value="high">高</option>
                  </select>
                </label>
              </div>
              {settingsError && <p className="floating-pet-settings-error" role="alert">{settingsError}</p>}
              <div className="floating-pet-settings-actions">
                <button type="button" onClick={closeAiSettings}>取消</button>
                <button type="submit" className="primary">保存 AI 设置</button>
              </div>
            </form>
          ) : (
            <>
              <PetMindMap
                messages={chatLog}
                busy={chatBusy}
                progress={agentProgress}
                petName={currentPetName}
                level={state.level}
                activeCount={activeInsights.length}
              />
              <div className="floating-pet-chat-input">
                <input
                  value={chatDraft}
                  onChange={(event) => setChatDraft(event.target.value)}
                  placeholder="写下问题，展开新分支…"
                  aria-label="和宠物聊天"
                  autoComplete="off"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                      event.preventDefault()
                      void sendChat()
                    }
                  }}
                />
                <button type="button" className="primary" disabled={chatBusy || !chatDraft.trim()} onClick={() => void sendChat()}>发送</button>
              </div>
            </>
          )}
        </section>
      )}

      <div
        className={`floating-pet-widget skin-${memory.skin} mood-${state.mood} facing-${facing} ${squashing ? 'squashing' : ''} ${sleeping ? 'sleeping' : ''} ${walking ? 'walking' : ''} ${panelOpen ? 'panel-open' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={`AI 电子宠物 ${currentPetName}，Lv.${state.level}，${sleeping ? '睡觉中' : state.moodLabel}，点击展开聊天面板，拖动可移动，方向键可微调位置`}
        aria-expanded={panelOpen}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => { dragRef.current = null }}
        onKeyDown={handleKeyDown}
      >
        {activeInsights.length > 0 && <span className="floating-pet-alert-dot" aria-hidden="true">{activeInsights.length}</span>}
        {sleeping && <span className="floating-pet-zzz" aria-hidden="true"><i>z</i><i>z</i><i>z</i></span>}
        <span className="floating-pet-name">{currentPetName} · Lv.{state.level}</span>
        {!panelOpen && speech && <span className="floating-pet-bubble" role="status" aria-live="polite">{speech}</span>}
        <PetFace mood={state.mood} skin={memory.skin} />
        <span className="floating-pet-shadow" />
      </div>
    </div>
  )
}
