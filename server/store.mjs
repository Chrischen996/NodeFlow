import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const MAX_HISTORY = 200

export function createStore(filePath) {
  let state = readState(filePath)

  function save() {
    mkdirSync(dirname(filePath), { recursive: true })
    const temp = `${filePath}.tmp`
    writeFileSync(temp, JSON.stringify(state, null, 2), 'utf8')
    renameSync(temp, filePath)
  }

  return {
    snapshot() {
      return state
    },
    record(payload, receivedAt) {
      const nodeId = payload.nodeId
      const history = state.history[nodeId] ?? []
      history.push({ timestamp: payload.timestamp, receivedAt, payload })
      state.history[nodeId] = history.slice(-MAX_HISTORY)
      state.latest[nodeId] = { receivedAt, payload }
      state.lastIngestAt = receivedAt
      save()
    },
  }
}

function readState(filePath) {
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf8'))
    if (parsed && typeof parsed === 'object') {
      return {
        latest: isObject(parsed.latest) ? parsed.latest : {},
        history: isObject(parsed.history) ? parsed.history : {},
        lastIngestAt: typeof parsed.lastIngestAt === 'string' ? parsed.lastIngestAt : null,
      }
    }
  } catch {
    // 首次启动或数据损坏时从空快照开始
  }
  return { latest: {}, history: {}, lastIngestAt: null }
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
