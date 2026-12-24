import type { AiInsight, AiOpsSummary } from './aiOps'

export type PetMood = 'happy' | 'calm' | 'worried' | 'alert'
export type PetActionKind = 'feed' | 'play' | 'comfort' | 'pat'
export type PetSkin = 'nova' | 'codex' | 'dewey' | 'fireball'

export const PET_SKINS: { id: PetSkin; label: string; shortName: string; description: string }[] = [
  { id: 'codex', label: 'Codex 蓝色小精灵', shortName: 'Codex', description: 'ChatGPT 同款蓝色小精灵，肚皮带 AI 结扣徽章' },
  { id: 'nova', label: 'Nova 蓝白猫耳', shortName: 'Nova', description: 'NodeFlow 默认电子宠物' },
  { id: 'dewey', label: 'Dewey 像素小鸭', shortName: 'Dewey', description: 'Codex 内置整理鸭风格' },
  { id: 'fireball', label: 'Fireball 小火苗', shortName: 'Fireball', description: 'Codex 内置火球精灵风格' },
]

export function petShortName(skin: PetSkin) {
  return PET_SKINS.find((item) => item.id === skin)?.shortName ?? 'Nova'
}

export type PetState = {
  name: string
  stage: number
  level: number
  exp: number
  expToNext: number
  energy: number
  bond: number
  mood: PetMood
  moodLabel: string
  moodReason: string
  speech: string
  alertCount: number
  focusNodeId: string | null
  focusNodeName: string | null
}

export type PetActionResult = {
  state: PetState
  memory: PetMemory
  message: string
  expGained: number
  leveledUp: boolean
}

export type PetMemory = {
  exp: number
  energy: number
  bond: number
  lastActionAt: number
  lastTickAt: number
  focusNodeId: string | null
  acknowledged: number
  resolved: number
  interactions: number
  visible: boolean
  x: number | null
  y: number | null
  skin: PetSkin
  wander: boolean
}

export const PET_STAGES = [
  { minLevel: 1, title: '量子蛋', subtitle: '正在感知集群心跳' },
  { minLevel: 2, title: '运维幼崽', subtitle: '学会辨认异常信号' },
  { minLevel: 4, title: '链路护航员', subtitle: '开始协助巡检节点' },
  { minLevel: 7, title: '星港守护者', subtitle: '与集群建立深度默契' },
] as const

export const initialPetMemory: PetMemory = {
  exp: 0,
  energy: 78,
  bond: 42,
  lastActionAt: 0,
  lastTickAt: 0,
  focusNodeId: null,
  acknowledged: 0,
  resolved: 0,
  interactions: 0,
  visible: true,
  x: null,
  y: null,
  skin: 'codex',
  wander: true,
}

const moodLabels: Record<PetMood, string> = {
  happy: '元气满满',
  calm: '安静值守',
  worried: '有点担心',
  alert: '高度警戒',
}

const moodReason: Record<PetMood, string> = {
  happy: '集群平稳，能量和默契都不错',
  calm: '节点运行平稳，正在安静陪你值守',
  worried: '发现需要关注的异常，想提醒你处理',
  alert: '有严重异常或离线节点，正在拉响警戒',
}

export const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(value)))
const expForLevel = (level: number) => 40 + (level - 1) * 22

function stageForLevel(level: number) {
  return [...PET_STAGES].reverse().find((stage) => level >= stage.minLevel) ?? PET_STAGES[0]
}

export function petLevel(exp: number) {
  let level = 1
  let remaining = exp
  while (remaining >= expForLevel(level) && level < 20) {
    remaining -= expForLevel(level)
    level += 1
  }
  return { level, expInLevel: remaining, expToNext: expForLevel(level) }
}

export function petSpeech(insights: AiInsight[], summary: AiOpsSummary, memory: PetMemory): string {
  const active = insights.filter((insight) => insight.status !== 'resolved')
  const critical = active.find((insight) => insight.severity === 'critical')
  if (critical) {
    return `${critical.nodeName} 出现「${critical.title}」！我建议先确认设备电源、网络或采集器，再决定要不要重启服务～`
  }
  const warning = active.find((insight) => insight.severity === 'warning')
  if (warning) {
    return `${warning.nodeName} 有点不舒服：${warning.title}。${warning.actionLabel}，要我陪你一起看吗？`
  }
  if (active.length > 0) {
    return `还有 ${active.length} 条观察项，我先替你盯着；${summary.autoWatch} 项可以自动观察。`
  }
  if (memory.resolved > 0) {
    return `已陪你处理 ${memory.resolved} 次异常，现在所有节点都很安静，来摸摸我吧！`
  }
  return '嗨！我是 NodeFlow 的 AI 宠物，集群一有风吹草动，我就会第一时间告诉你。'
}

export function derivePetState(insights: AiInsight[], summary: AiOpsSummary, memory: PetMemory, nodeNames: Record<string, string> = {}): PetState {
  const active = insights.filter((insight) => insight.status !== 'resolved')
  const critical = active.filter((insight) => insight.severity === 'critical')
  const warning = active.filter((insight) => insight.severity === 'warning')
  const mood: PetMood = critical.length > 0 ? 'alert' : warning.length > 0 || summary.manualRequired > 0 ? 'worried' : memory.energy < 30 ? 'calm' : memory.bond >= 70 ? 'happy' : 'calm'
  const focus = critical[0] ?? warning[0] ?? active[0] ?? null
  const { level, expInLevel, expToNext } = petLevel(memory.exp)
  const stage = stageForLevel(level)

  return {
    name: petShortName(memory.skin),
    stage: stage.minLevel,
    level,
    exp: expInLevel,
    expToNext,
    energy: clamp(memory.energy, 0, 100),
    bond: clamp(memory.bond, 0, 100),
    mood,
    moodLabel: moodLabels[mood],
    moodReason: moodReason[mood],
    speech: petSpeech(insights, summary, memory),
    alertCount: active.length,
    focusNodeId: memory.focusNodeId ?? focus?.nodeId ?? null,
    focusNodeName: memory.focusNodeId
      ? nodeNames[memory.focusNodeId] ?? memory.focusNodeId
      : focus?.nodeName ?? null,
  }
}

export function tickPetMemory(memory: PetMemory, now: number, activeAlerts: number): PetMemory {
  if (!memory.lastTickAt) return { ...memory, lastTickAt: now }
  const intervals = Math.min(12, Math.floor((now - memory.lastTickAt) / 8000))
  if (intervals <= 0) return memory
  const drain = intervals * (activeAlerts > 0 ? 2 : 1)
  return {
    ...memory,
    energy: clamp(memory.energy - drain, 5, 100),
    lastTickAt: now,
  }
}

const actionConfig: Record<PetActionKind, { label: string; exp: number; energy: number; bond: number; verb: string }> = {
  feed: { label: '喂数据糖', exp: 12, energy: 22, bond: 5, verb: '嚼着数据糖，电量回满了一格' },
  play: { label: '陪它玩', exp: 16, energy: -9, bond: 9, verb: '追着链路光点跑了一圈，开心得发光' },
  comfort: { label: '安抚一下', exp: 10, energy: 5, bond: 8, verb: '靠在你手心里，警戒状态缓和了些' },
  pat: { label: '摸摸头', exp: 6, energy: 2, bond: 4, verb: '眯起眼睛蹭了蹭，亲密度上升' },
}

export function applyPetAction(memory: PetMemory, kind: PetActionKind, now: number, insights: AiInsight[], summary: AiOpsSummary): PetActionResult {
  const config = actionConfig[kind]
  const beforeLevel = petLevel(memory.exp).level
  const cooldown = now - memory.lastActionAt < 1200
  const expGained = cooldown ? 1 : config.exp
  const nextMemory: PetMemory = {
    ...memory,
    exp: memory.exp + expGained,
    energy: clamp(memory.energy + config.energy, 5, 100),
    bond: clamp(memory.bond + config.bond, 0, 100),
    lastActionAt: now,
    lastTickAt: now,
    interactions: memory.interactions + 1,
  }
  const state = derivePetState(insights, summary, nextMemory)
  const leveledUp = state.level > beforeLevel
  const stageUp = leveledUp && PET_STAGES.some((stage) => stage.minLevel === state.level)
  const message = leveledUp
    ? stageUp
      ? `${state.name} 进化成「${stageForLevel(state.level).title}」啦！${config.verb}。`
      : `${state.name} 升到 Lv.${state.level} 了！${config.verb}。`
    : `${state.name} ${config.verb}。`
  return { state, memory: nextMemory, message, expGained, leveledUp }
}

export function petActionLabel(kind: PetActionKind) {
  return actionConfig[kind].label
}

export function clampPetPosition(x: number, y: number, width = 96, height = 116) {
  const maxX = Math.max(0, window.innerWidth - width - 8)
  const maxY = Math.max(0, window.innerHeight - height - 8)
  return { x: Math.round(Math.max(8, Math.min(maxX, x))), y: Math.round(Math.max(8, Math.min(maxY, y))) }
}

export function defaultPetPosition() {
  return clampPetPosition(window.innerWidth - 150, window.innerHeight - 210)
}

export function parsePetMemory(raw: string | null): PetMemory {
  if (!raw) return initialPetMemory
  try {
    const parsed = JSON.parse(raw) as Partial<PetMemory>
    const finite = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback
    return {
      exp: Math.max(0, finite(parsed.exp, initialPetMemory.exp)),
      energy: Math.max(5, Math.min(100, finite(parsed.energy, initialPetMemory.energy))),
      bond: Math.max(0, Math.min(100, finite(parsed.bond, initialPetMemory.bond))),
      lastActionAt: finite(parsed.lastActionAt, 0),
      lastTickAt: finite(parsed.lastTickAt, 0),
      focusNodeId: typeof parsed.focusNodeId === 'string' ? parsed.focusNodeId : null,
      acknowledged: Math.max(0, finite(parsed.acknowledged, 0)),
      resolved: Math.max(0, finite(parsed.resolved, 0)),
      interactions: Math.max(0, finite(parsed.interactions, 0)),
      visible: typeof parsed.visible === 'boolean' ? parsed.visible : true,
      x: parsed.x === null || parsed.x === undefined ? null : finite(parsed.x, 0),
      y: parsed.y === null || parsed.y === undefined ? null : finite(parsed.y, 0),
      skin: parsed.skin === 'nova' || parsed.skin === 'codex' || parsed.skin === 'dewey' || parsed.skin === 'fireball'
        ? parsed.skin
        : initialPetMemory.skin,
      wander: typeof parsed.wander === 'boolean' ? parsed.wander : initialPetMemory.wander,
    }
  } catch {
    return initialPetMemory
  }
}
