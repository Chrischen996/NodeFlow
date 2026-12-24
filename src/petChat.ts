import type { AiCategory, AiDecision, AiInsight, AiOpsSummary } from './aiOps'
import { petShortName, type PetActionKind, type PetMemory, type PetSkin } from './aiPet'

export type PetChatEffect =
  | { type: 'action'; action: PetActionKind }
  | { type: 'skin'; skin: PetSkin }
  | { type: 'wander'; enabled: boolean }
  | { type: 'open-ai' }
  | { type: 'open-workbench' }
  | { type: 'focus-node'; nodeId: string; nodeName: string }
  | { type: 'acknowledge'; insightId: string; nodeName: string }
  | { type: 'resolve'; insightId: string; nodeName: string }
  | { type: 'run-decision'; decisionId: string; decisionLabel: string; nodeName: string }

export type PetChatResponse = {
  reply: string
  effect: PetChatEffect | null
}

export type PetChatContext = {
  insights: AiInsight[]
  decisions: AiDecision[]
  summary: AiOpsSummary
  memory: PetMemory
  nodeNames: Record<string, string>
}

type NodeRef = { id: string; name: string }

const categoryTips: Record<AiCategory, string> = {
  offline: '先检查电源、网络连线和采集器进程',
  docker: '重启 Docker Engine 并清理镜像日志',
  vpn: '重建 OpenConnect 隧道，必要时核对服务端配置',
  pi: '重启 Pi Node 采集器，并检查系统服务状态',
  network: '排查链路拥塞与主机负载，必要时改走备用链路',
  resource: '降低节点负载、清理缓存，并盯住 CPU 与内存水位',
}

const skinPatterns: { skin: PetSkin; pattern: RegExp }[] = [
  { skin: 'codex', pattern: /codex|蓝色小精灵|蓝精灵|小机器人/i },
  { skin: 'nova', pattern: /nova|猫耳|蓝白猫/i },
  { skin: 'dewey', pattern: /dewey|小鸭|鸭子/i },
  { skin: 'fireball', pattern: /fireball|火苗|火球/i },
]

function response(reply: string, effect: PetChatEffect | null = null): PetChatResponse {
  return { reply, effect }
}

function activeInsights(context: PetChatContext) {
  return context.insights.filter((item) => item.status !== 'resolved')
}

function nodeAliases(node: NodeRef) {
  const parts = node.name.split('·').map((part) => part.trim()).filter(Boolean)
  const aliases = [
    node.id,
    node.name,
    node.name.replace(/\s*·\s*|\s+/g, ''),
    ...parts,
    ...parts.flatMap((part) => part.split(/\s+/)),
    ...parts.map((part) => part.replace(/(?:节点|电脑|主机|\d+)/g, '').trim()),
  ]
  return [...new Set(aliases.map((alias) => alias.toLowerCase()))]
    .filter((alias) => alias.length >= 2 && !/^\d+$/.test(alias))
}

function knownNodes(context: PetChatContext): NodeRef[] {
  const nodes = new Map<string, NodeRef>()
  for (const insight of context.insights) nodes.set(insight.nodeId, { id: insight.nodeId, name: insight.nodeName })
  for (const [id, name] of Object.entries(context.nodeNames)) nodes.set(id, { id, name })
  return [...nodes.values()]
}

function matchNode(text: string, context: PetChatContext): { node: NodeRef | null; ambiguous: NodeRef[] } {
  const lower = text.toLowerCase()
  const nodes = knownNodes(context)
  const exact = nodes.filter((node) => {
    const compact = node.name.replace(/\s*·\s*|\s+/g, '').toLowerCase()
    return lower.includes(node.id.toLowerCase()) || lower.includes(node.name.toLowerCase()) || lower.includes(compact)
  })
  if (exact.length === 1) return { node: exact[0], ambiguous: [] }
  if (exact.length > 1) return { node: null, ambiguous: exact }

  const ranked = nodes
    .map((node) => ({
      node,
      score: nodeAliases(node).reduce((total, alias) => lower.includes(alias) ? total + alias.length : total, 0),
    }))
    .filter((item) => item.score > 0)
    .sort((first, second) => second.score - first.score)
  if (ranked.length === 0) return { node: null, ambiguous: [] }
  const bestScore = ranked[0].score
  const best = ranked.filter((item) => item.score === bestScore).map((item) => item.node)
  return best.length === 1 ? { node: best[0], ambiguous: [] } : { node: null, ambiguous: best }
}

function pickInsight(context: PetChatContext, nodeId?: string) {
  const active = activeInsights(context)
  return nodeId ? active.find((item) => item.nodeId === nodeId) ?? active.find((item) => item.id === nodeId) : active[0]
}

function ambiguousReply(nodes: NodeRef[]) {
  return `这几台节点都匹配：${nodes.map((node) => `${node.name}（${node.id}）`).join('、')}。请告诉我完整名称或编号，我马上处理。`
}

function describeInsight(insight: AiInsight) {
  const severity = insight.severity === 'critical' ? '严重' : insight.severity === 'warning' ? '需关注' : '提示'
  const evidence = insight.evidence[0] ? `原因是「${insight.evidence[0]}」。` : ''
  return `${insight.nodeName} 当前有${severity}异常「${insight.title}」（置信度 ${Math.round(insight.confidence * 100)}%）。${evidence}建议${insight.actionLabel}。`
}

function parseAction(text: string): PetActionKind | null {
  if (/(?:喂|投喂|投食)|(?:吃|来).*(?:数据糖|糖|零食)/.test(text)) return 'feed'
  if (/摸摸|摸头|揉揉|顺毛|拍头|\brua\b/i.test(text)) return 'pat'
  if (/安抚|安慰|抱抱|别怕|乖一点|辛苦了|冷静点/.test(text)) return 'comfort'
  if (/陪你玩|陪我玩|一起玩|玩耍|玩一会|玩游戏|追着.*光点/.test(text)) return 'play'
  return null
}

function parseSkin(text: string): PetSkin | null {
  if (!/(?:换成|换回|切换|变身|变成|改用|选择)/.test(text)) return null
  return skinPatterns.find((item) => item.pattern.test(text))?.skin ?? null
}

export function respondToPetChat(question: string, context: PetChatContext): PetChatResponse {
  const text = question.trim()
  const lower = text.toLowerCase()
  const active = activeInsights(context)
  const name = petShortName(context.memory.skin)
  const mentioned = matchNode(text, context)

  if (/你会什么|能做什么|怎么用|帮助|help/.test(lower)) {
    return response(`你可以直接跟我说：「喂你吃数据糖」「摸摸头」「深圳怎么了」「确认深圳异常」「定位深圳」「打开 AI 运维」「换成猫耳」，还可以问我现在最严重的异常。`)
  }

  const nextSkin = parseSkin(text)
  if (nextSkin) {
    const nextName = petShortName(nextSkin)
    return response(`好呀，已经切换成 ${nextName} 了。接下来也直接和我聊天就行～`, { type: 'skin', skin: nextSkin })
  }

  if (/别乱跑|不要乱跑|待着别动|固定住|停一下/.test(text)) {
    return response('好，我会停在原地陪你，需要活动时再叫我。', { type: 'wander', enabled: false })
  }
  if (/自由溜达|自由活动|随便走走|到处逛逛|动起来/.test(text)) {
    return response('好耶，我会在你附近自由溜达，不会跑远～', { type: 'wander', enabled: true })
  }

  if (/(?:打开|进入|切换|去|看看).*(?:ai.*运维|ai.*助手|运维助手)/i.test(lower)) {
    return response(`已帮你打开 AI 运维助手。现在有 ${active.length} 项异常，${context.summary.manualRequired} 项需要你确认。`, { type: 'open-ai' })
  }
  if (/(?:打开|回到|返回|进入|去).*工作台/.test(text)) {
    return response('已带你回到工作台，集群运行树就在前面。', { type: 'open-workbench' })
  }

  const action = parseAction(text)
  if (action) return response('好呀，我来回应你～', { type: 'action', action })

  if (mentioned.ambiguous.length > 1) return response(ambiguousReply(mentioned.ambiguous))

  const node = mentioned.node
  if (node) {
    const target = pickInsight(context, node.id)
    const targetNode = target ? { id: target.nodeId, name: target.nodeName } : node
    if (/确认|知道了|已读|记下/.test(text)) {
      if (!target) return response(`${targetNode.name} 现在没有需要确认的活跃异常。`)
      if (target.status !== 'open') return response(`${targetNode.name} 的「${target.title}」已经确认过啦，我继续帮你盯着。`)
      return response(`收到，已确认 ${target.nodeName} 的「${target.title}」，我会替你继续关注。`, {
        type: 'acknowledge',
        insightId: target.id,
        nodeName: target.nodeName,
      })
    }
    if (/已经?(?:处理|解决)|处理好|解决了|修好|搞定|完成了/.test(text)) {
      if (!target) return response(`${targetNode.name} 现在没有待处理的异常。`)
      return response(`太好了，已把 ${target.nodeName} 的「${target.title}」记为已处理。`, {
        type: 'resolve',
        insightId: target.id,
        nodeName: target.nodeName,
      })
    }
    if (/定位|带我去|看看.*详情|打开.*节点|在哪里/.test(text)) {
      return response(`已定位到 ${targetNode.name}（${targetNode.id}）。`, {
        type: 'focus-node',
        nodeId: targetNode.id,
        nodeName: targetNode.name,
      })
    }
    const wantsAdvice = /建议|怎么办|怎么修|如何处理|怎么处理|修复/.test(text)
    const wantsRun = /执行|按.*建议|应用.*方案|帮我(?:处理|重启|修复|重连)|直接(?:处理|重启|重连)/.test(text)
    if (wantsRun && !wantsAdvice) {
      const decision = context.decisions.find((item) => item.insightId === target?.id)
      if (!decision) return response(`${targetNode.name} 当前没有可以执行的建议。`)
      return response(`收到，已为你调出 ${decision.nodeName} 的「${decision.label}」确认流程，请确认后执行。`, {
        type: 'run-decision',
        decisionId: decision.id,
        decisionLabel: decision.label,
        nodeName: decision.nodeName,
      })
    }
    if (wantsAdvice) {
      if (!target) return response(`${targetNode.name} 目前运行平稳，没有需要执行的修复建议。`)
      return response(`${target.nodeName} 的处理建议是：${target.actionLabel}。${categoryTips[target.category]}。`)
    }
    if (!target) return response(`${targetNode.name} 目前没有活跃异常，状态很安静。`)
    return response(describeInsight(target))
  }

  if (/确认.*异常/.test(text)) {
    const target = active.find((item) => item.status === 'open') ?? active[0]
    if (!target) return response('现在没有待确认的异常。')
    return response(`收到，已确认 ${target.nodeName} 的「${target.title}」。`, {
      type: 'acknowledge',
      insightId: target.id,
      nodeName: target.nodeName,
    })
  }
  if (/定位.*异常|带我去.*异常|看看.*异常详情/.test(text)) {
    const target = active[0]
    if (!target) return response('现在没有异常需要定位。')
    return response(`已定位到最需要关注的 ${target.nodeName}。`, {
      type: 'focus-node',
      nodeId: target.nodeId,
      nodeName: target.nodeName,
    })
  }
  if (/(?:把.*)?(?:异常|告警)?.*(?:标记|记为|设成).*已处理|已经?(?:处理|解决)(?:掉)?(?:最严重|异常|告警)/.test(text)) {
    const target = active[0]
    if (!target) return response('现在没有待处理的异常。')
    return response(`已把最严重的 ${target.nodeName}「${target.title}」记为已处理。`, {
      type: 'resolve',
      insightId: target.id,
      nodeName: target.nodeName,
    })
  }
  if (/执行.*建议|按建议|应用.*建议|直接处理/.test(text)) {
    const target = active[0]
    const decision = target ? context.decisions.find((item) => item.insightId === target.id) : undefined
    if (!target || !decision) return response('现在没有可以执行的建议。')
    return response(`已为你调出 ${decision.nodeName} 的「${decision.label}」确认流程，请确认后执行。`, {
      type: 'run-decision',
      decisionId: decision.id,
      decisionLabel: decision.label,
      nodeName: decision.nodeName,
    })
  }

  if (/你好|hi|hello|在吗|你是谁|你叫什么/.test(lower)) {
    return response(`嗨！我是 ${name}，NodeFlow 的运维小助手。集群目前有 ${active.length} 项异常在盯着。想互动、查异常或者去工作台，直接和我说就行～`)
  }
  if (/建议|怎么办|怎么修|如何处理|怎么处理|修复/.test(lower)) {
    const target = active.find((item) => item.severity === 'critical') ?? active[0]
    if (!target) return response('现在没有需要动手的异常，保持观察就好。等哪台节点闹脾气，我第一个喊你～')
    return response(`${target.nodeName} 建议：${target.actionLabel}（置信度 ${Math.round(target.confidence * 100)}%）。${categoryTips[target.category]}。`)
  }
  if (/异常|告警|严重|故障|出问题/.test(lower)) {
    if (active.length === 0) return response('现在集群很干净，一项活跃异常都没有，我继续安静值守～')
    const target = active.find((item) => item.severity === 'critical') ?? active[0]
    return response(`当前最需要看的是 ${target.nodeName} 的「${target.title}」（置信度 ${Math.round(target.confidence * 100)}%）。${categoryTips[target.category]}。`)
  }
  if (/睡|休息|状态|心情|能量|几级|等级/.test(lower)) {
    return response(`我现在能量 ${context.memory.energy}%、亲密 ${context.memory.bond}%。${context.memory.energy >= 60 ? '状态不错，可以继续陪你盯集群！' : '有点累了，和我说一声「喂你吃数据糖」让我回回血吧～'}`)
  }
  if (/谢谢|辛苦|真棒|乖/.test(lower)) {
    return response(`不客气！${name}会一直在这里陪你。`)
  }
  if (/晚安|睡觉/.test(lower)) {
    return response('晚安，我会安静守在角落里；有异常时再叫醒你。')
  }
  if (/节点|机器|集群/.test(lower)) {
    return response(context.summary.headline || '集群整体平稳，我持续观察中。')
  }

  return response(`我听见啦！可以问我集群异常，也可以说「摸摸头」「喂你吃数据糖」「打开 AI 运维」。想知道我最擅长什么，就说「你会什么」。`)
}
