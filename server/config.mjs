import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function parseTokens(raw) {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    return Object.fromEntries(
      Object.entries(parsed).filter(([id, token]) =>
        typeof id === 'string' && id.length > 0 && typeof token === 'string' && token.length > 0,
      ),
    )
  } catch {
    return {}
  }
}

export function loadDeviceTokens() {
  let fromFile = {}
  try {
    fromFile = parseTokens(readFileSync(join(root, 'server', 'nodes.json'), 'utf8'))
  } catch {
    fromFile = {}
  }
  return { ...fromFile, ...parseTokens(process.env.NODEFLOW_TOKENS) }
}

export function port() {
  const value = Number(process.env.PORT ?? 8787)
  return Number.isInteger(value) && value > 0 && value < 65536 ? value : 8787
}

export function dataFile() {
  return process.env.NODEFLOW_DATA_FILE || join(root, 'server', 'data', 'nodes.json')
}

export function distDir() {
  return join(root, 'dist')
}
