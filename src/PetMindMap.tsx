import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import './pet-mindmap.css'

export type PetMindMapMessage = {
  role: 'user' | 'pet'
  text: string
  context?: boolean
  steps?: string[]
}

type PetMindMapProps = {
  messages: PetMindMapMessage[]
  busy: boolean
  progress: string | null
  petName: string
  level: number
  activeCount: number
}

type BranchKind = 'standby' | 'notice' | 'topic'

type MindBranch = {
  id: string
  kind: BranchKind
  order: number
  title: string
  user?: PetMindMapMessage
  replies: PetMindMapMessage[]
  pending: boolean
}

type MindLink = { id: string; main: string; ghost: string; soft: boolean }

type BranchToggleProps = { expanded: boolean; controls: string; label: string; onToggle: () => void }

function buildBranches(messages: PetMindMapMessage[], busy: boolean): MindBranch[] {
  const branches: MindBranch[] = []
  let topicOrder = 0
  let userSeen = false
  let awaitingReply: MindBranch | null = null
  let standalone: MindBranch | null = null

  messages.forEach((message, index) => {
    if (message.role === 'user') {
      userSeen = true
      standalone = null
      topicOrder += 1
      const branch: MindBranch = {
        id: `topic-${index}`,
        kind: 'topic',
        order: topicOrder,
        title: '你的主题',
        user: message,
        replies: [],
        pending: false,
      }
      awaitingReply = branch
      branches.push(branch)
      return
    }
    if (awaitingReply) {
      awaitingReply.replies.push(message)
      awaitingReply = null
      return
    }
    if (!standalone) {
      standalone = {
        id: `notice-${index}`,
        kind: userSeen ? 'notice' : 'standby',
        order: 0,
        title: userSeen ? '设置通知' : '持续值守',
        replies: [],
        pending: false,
      }
      branches.push(standalone)
    }
    standalone.replies.push(message)
  })

  const lastBranch = branches[branches.length - 1]
  if (busy && lastBranch?.kind === 'topic') lastBranch.pending = true
  return branches
}

function round(value: number) {
  return Math.round(value * 10) / 10
}

function sketchCurve(startX: number, startY: number, endX: number, endY: number, wobble: number) {
  const bend = Math.max(10, Math.min(22, (endX - startX) * 0.55))
  const controlX = startX + bend
  return `M ${round(startX)} ${round(startY)} C ${round(controlX)} ${round(startY + wobble)}, ${round(controlX + 1.5)} ${round(endY - wobble)}, ${round(endX)} ${round(endY)}`
}

function sameLinks(previous: MindLink[], next: MindLink[]) {
  return previous.length === next.length
    && previous.every((link, index) => link.id === next[index].id && link.main === next[index].main && link.ghost === next[index].ghost && link.soft === next[index].soft)
}

function BranchToggle({ expanded, controls, label, onToggle }: BranchToggleProps) {
  return (
    <button
      type="button"
      className="floating-pet-mind-toggle"
      data-mind-branch-toggle
      aria-expanded={expanded}
      aria-controls={controls}
      aria-label={label}
      onClick={onToggle}
    >
      <svg viewBox="0 0 10 6" aria-hidden="true">
        <path d="M1 1 5 5 9 1" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

export default function PetMindMap({ messages, busy, progress, petName, level, activeCount }: PetMindMapProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const rootRef = useRef<HTMLElement | null>(null)
  const topicRefs = useRef(new Map<string, HTMLDivElement>())
  const [links, setLinks] = useState<MindLink[]>([])
  const [collapsedIds, setCollapsedIds] = useState<ReadonlySet<string>>(() => new Set())
  const rawId = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const arrowId = `pet-mind-arrow-${rawId}`
  const softArrowId = `pet-mind-arrow-soft-${rawId}`
  const branches = useMemo(() => buildBranches(messages, busy), [messages, busy])

  const registerTopic = useCallback((id: string, node: HTMLDivElement | null) => {
    if (node) topicRefs.current.set(id, node)
    else topicRefs.current.delete(id)
  }, [])

  const toggleBranch = useCallback((id: string) => {
    setCollapsedIds((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const measureLinks = useCallback(() => {
    const canvas = canvasRef.current
    const root = rootRef.current
    if (!canvas || !root) return
    const canvasRect = canvas.getBoundingClientRect()
    const rootRect = root.getBoundingClientRect()
    if (canvasRect.width === 0 || rootRect.width === 0) return

    const startX = rootRect.right - canvasRect.left - 2
    const startY = rootRect.top - canvasRect.top + rootRect.height / 2
    const next: MindLink[] = []
    branches.forEach((branch) => {
      const topic = topicRefs.current.get(branch.id)
      if (!topic) return
      const rect = topic.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return
      const endX = rect.left - canvasRect.left - 1
      const endY = rect.top - canvasRect.top + rect.height / 2
      next.push({
        id: branch.id,
        main: sketchCurve(startX, startY, endX, endY, -1.5),
        ghost: sketchCurve(startX + 1, startY + 3.5, endX + 1, endY + 2.5, -1),
        soft: branch.kind !== 'topic',
      })
    })
    setLinks((previous) => (sameLinks(previous, next) ? previous : next))
  }, [branches])

  useEffect(() => {
    const scroller = scrollRef.current
    const canvas = canvasRef.current
    if (!scroller || !canvas) return
    let frame = 0
    const scheduleMeasure = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        measureLinks()
      })
    }
    const observer = new ResizeObserver(scheduleMeasure)
    observer.observe(canvas)
    if (rootRef.current) observer.observe(rootRef.current)
    canvas.querySelectorAll<HTMLElement>('.floating-pet-mind-topic').forEach((node) => observer.observe(node))
    scroller.addEventListener('scroll', scheduleMeasure, { passive: true })
    window.addEventListener('resize', scheduleMeasure)
    scheduleMeasure()
    return () => {
      observer.disconnect()
      scroller.removeEventListener('scroll', scheduleMeasure)
      window.removeEventListener('resize', scheduleMeasure)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [measureLinks, collapsedIds])

  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const frame = requestAnimationFrame(() => {
      scroller.scrollTop = scroller.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [messages.length, progress, busy])

  return (
    <div ref={scrollRef} className="floating-pet-chat-log floating-pet-mindmap-scroll" aria-live="polite" aria-busy={busy}>
      <div ref={canvasRef} className="floating-pet-mindmap">
        <svg className="floating-pet-mind-links" aria-hidden="true">
          <defs>
            <marker id={arrowId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <polyline points="1,1.5 8,5 1.8,8.5" fill="none" stroke="#4d4a5f" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
            <marker id={softArrowId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <polyline points="1,1.5 8,5 1.8,8.5" fill="none" stroke="#7470b8" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
            </marker>
          </defs>
          {links.map((link) => (
            <g key={link.id}>
              <path className="floating-pet-mind-link ghost" d={link.ghost} />
              <path className={`floating-pet-mind-link${link.soft ? ' soft' : ''}`} d={link.main} markerEnd={`url(#${link.soft ? softArrowId : arrowId})`} />
            </g>
          ))}
        </svg>

        <aside ref={rootRef} className="floating-pet-mind-root" aria-label={`${petName} 思维导图`}>
          <span className="floating-pet-mind-count" title={`${activeCount} 项活跃`}>{activeCount}</span>
          <span className="floating-pet-mind-root-icon" aria-hidden="true">✦</span>
          <strong className="floating-pet-mind-root-name">{petName}</strong>
          <span className="floating-pet-mind-root-meta"><b>Agent</b><i>Lv.{level}</i></span>
        </aside>

        <div className="floating-pet-mind-branches">
          {branches.map((branch) => {
            const expanded = !collapsedIds.has(branch.id)
            const childrenId = `pet-mind-children-${branch.id}`
            const topicName = branch.kind === 'topic' ? `主题 ${branch.order}` : branch.title
            const toggle = (
              <BranchToggle
                expanded={expanded}
                controls={childrenId}
                label={`${expanded ? '折叠' : '展开'}${topicName}`}
                onToggle={() => toggleBranch(branch.id)}
              />
            )
            return (
              <section key={branch.id} className={`floating-pet-mind-branch kind-${branch.kind}`} data-kind={branch.kind}>
                {branch.kind === 'topic' && branch.user ? (
                  <div ref={(node) => registerTopic(branch.id, node)} className="floating-pet-mind-topic floating-pet-mind-topic-question">
                    <span className="floating-pet-mind-tape" aria-hidden="true" />
                    <span className="floating-pet-mind-topic-label"><i aria-hidden="true" />主题 {String(branch.order).padStart(2, '0')}</span>
                    <p className="floating-pet-mind-question floating-pet-chat-msg user">{branch.user.text}</p>
                    {toggle}
                  </div>
                ) : (
                  <div ref={(node) => registerTopic(branch.id, node)} className="floating-pet-mind-topic floating-pet-mind-topic-standby">
                    <span className="floating-pet-mind-topic-dot" aria-hidden="true" />
                    <span className="floating-pet-mind-topic-title">{branch.title}</span>
                    {toggle}
                  </div>
                )}

                <div id={childrenId} className="floating-pet-mind-children" hidden={!expanded}>
                  {branch.replies.map((reply, replyIndex) => (
                    <Fragment key={`${branch.id}-reply-${replyIndex}`}>
                      {reply.steps && reply.steps.length > 0 && (
                        <div className="floating-pet-mind-tools floating-pet-agent-trace">
                          <span className="floating-pet-mind-tool-label">Agent ·</span>{' '}
                          {reply.steps.map((step, stepIndex) => (
                            <Fragment key={`${stepIndex}-${step}`}>
                              {stepIndex > 0 && <>{' '}<span className="floating-pet-mind-arrow" aria-hidden="true">→</span>{' '}</>}
                              <span className="floating-pet-mind-tool">{step}</span>
                            </Fragment>
                          ))}
                        </div>
                      )}
                      <article className="floating-pet-mind-answer floating-pet-chat-msg pet">
                        <span className="floating-pet-mind-tape" aria-hidden="true" />
                        <span className="floating-pet-mind-kicker">AGENT 回答</span>
                        <p className="floating-pet-mind-text">{reply.text}</p>
                      </article>
                    </Fragment>
                  ))}
                  {branch.pending && (
                    <article className="floating-pet-mind-answer floating-pet-mind-pending floating-pet-chat-msg pet">
                      <span className="floating-pet-mind-kicker">AGENT 思考中</span>
                      <p className="floating-pet-mind-text">{progress ?? '正在回应…'}</p>
                      <span className="floating-pet-mind-dots" aria-hidden="true"><i /><i /><i /></span>
                    </article>
                  )}
                </div>
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}
