import { createServer } from 'node:http'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { randomUUID, timingSafeEqual } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dataFile, distDir, loadDeviceTokens, port } from './config.mjs'
import { createStore } from './store.mjs'
import { handleAiRequest } from './ai.mjs'

const root = join(fileURLToPath(new URL('..', import.meta.url)), '..')
const webServerUrl = process.env.WEB_SERVER_URL?.trim().replace(/\/$/, '') || ''
try {
  process.loadEnvFile?.()
} catch {
  // A missing .env file falls back to process environment variables.
}
const tokens = loadDeviceTokens()
const store = createStore(dataFile())
const HEARTBEAT_TIMEOUT_MS = 15_000
const MAX_BODY_BYTES = 64 * 1024
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
}

function sendJson(response, status, body) {
  const text = JSON.stringify(body)
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  })
  response.end(text)
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    request.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        request.destroy()
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

function tokenMatches(expected, provided) {
  if (!expected || !provided) return false
  const left = Buffer.from(expected)
  const right = Buffer.from(provided)
  return left.length === right.length && timingSafeEqual(left, right)
}

function requestToken(request) {
  const header = request.headers.authorization
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim()
  }
  const direct = request.headers['x-device-token']
  return typeof direct === 'string' ? direct.trim() : ''
}

function validatePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return '上报数据格式错误'
  if (typeof payload.nodeId !== 'string' || !Object.hasOwn(tokens, payload.nodeId)) return '未登记的节点或令牌'
  const numeric = ['cpu', 'memory', 'disk', 'latency', 'jitter', 'loss']
  for (const key of numeric) {
    const value = payload[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1000) {
      return `无效指标：${key}`
    }
  }
  if (payload.cpu > 100 || payload.memory > 100 || payload.disk > 100 || payload.loss > 100) {
    return '百分比指标超出范围'
  }
  const stamp = Date.parse(payload.timestamp)
  if (!Number.isFinite(stamp) || Math.abs(Date.now() - stamp) > 60_000) return '时间戳无效或过期'
  return null
}

function buildNodes() {
  const now = Date.now()
  const latest = store.snapshot().latest
  return Object.keys(tokens).map((nodeId) => {
    const entry = latest[nodeId]
    if (!entry || now - Date.parse(entry.receivedAt) > HEARTBEAT_TIMEOUT_MS) {
      return {
        id: nodeId,
        name: nodeId,
        location: '未知',
        host: '—',
        health: 'offline',
        pi: 'unknown',
        docker: 'unknown',
        vpn: 'unknown',
        cpu: 0,
        memory: 0,
        disk: 0,
        latency: 0,
        jitter: 0,
        loss: 0,
        uptime: '—',
        version: '—',
        lastHeartbeatAt: entry?.receivedAt ?? null,
        lastHeartbeatSeconds: entry ? Math.round((now - Date.parse(entry.receivedAt)) / 1000) : null,
      }
    }
    return {
      ...entry.payload,
      id: nodeId,
      lastHeartbeatAt: entry.receivedAt,
      lastHeartbeatSeconds: Math.round((now - Date.parse(entry.receivedAt)) / 1000),
    }
  })
}

function serveStatic(request, response, pathname) {
  if (webServerUrl) {
    const upstream = `${webServerUrl}${pathname}`
    fetch(upstream, { signal: AbortSignal.timeout(5000) })
      .then(async (remote) => {
        response.writeHead(remote.status, {
          'Content-Type': remote.headers.get('content-type') ?? 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        })
        response.end(Buffer.from(await remote.arrayBuffer()))
      })
      .catch(() => sendJson(response, 502, { error: '前端开发服务器不可用' }))
    return
  }
  const dir = distDir()
  if (!existsSync(dir)) return sendJson(response, 404, { error: '前端尚未构建' })
  const relative = normalize(pathname === '/' ? '/index.html' : pathname).replace(/^(\.\.[/\\])+/, '')
  const full = join(dir, relative)
  if (!full.startsWith(dir + sep) && full !== join(dir, 'index.html')) {
    return sendJson(response, 403, { error: '禁止访问' })
  }
  const target = existsSync(full) && statSync(full).isFile() ? full : join(dir, 'index.html')
  if (!existsSync(target)) return sendJson(response, 404, { error: '文件不存在' })

  response.writeHead(200, {
    'Content-Type': MIME[extname(target)] ?? 'application/octet-stream',
    'Cache-Control': target.endsWith('index.html') ? 'no-cache' : 'public, max-age=3600',
  })
  createReadStream(target).pipe(response)
}

createServer(async (request, response) => {
  let url
  try {
    url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`)
  } catch {
    return sendJson(response, 400, { error: '请求地址无效' })
  }
  if (url.pathname.startsWith('/api/ai/')) {
    try {
      if (await handleAiRequest(request, response, url.pathname)) return
    } catch {
      if (!response.headersSent) {
        return sendJson(response, 500, { error: 'AI 请求处理失败' })
      }
      if (!response.writableEnded) response.end()
      return
    }
  }

  response.setHeader('Access-Control-Allow-Origin', '*')
  response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Token')
  if (request.method === 'OPTIONS') {
    response.writeHead(204)
    response.end()
    return
  }

  try {
    if (request.method === 'GET' && url.pathname === '/api/health') {
      const snapshot = store.snapshot()
      return sendJson(response, 200, {
        ok: true,
        nodeCount: Object.keys(tokens).length,
        lastIngestAt: snapshot.lastIngestAt,
      })
    }
    if (request.method === 'GET' && url.pathname === '/api/nodes') {
      const nodes = buildNodes()
      return sendJson(response, 200, {
        mode: 'live',
        updatedAt: new Date().toISOString(),
        nodes,
      })
    }
    if (request.method === 'POST' && url.pathname === '/api/ingest') {
      const raw = await readBody(request)
      let payload
      try {
        payload = JSON.parse(raw)
      } catch {
        return sendJson(response, 400, { error: 'JSON 格式错误' })
      }
      const error = validatePayload(payload)
      if (error) return sendJson(response, 400, { error })
      if (!tokenMatches(tokens[payload.nodeId], requestToken(request))) {
        return sendJson(response, 401, { error: '设备令牌无效' })
      }
      const receivedAt = new Date().toISOString()
      store.record({ ...payload, id: payload.nodeId }, receivedAt)
      return sendJson(response, 200, { ok: true, receivedAt, requestId: randomUUID().slice(0, 8) })
    }
    if (request.method === 'GET') return serveStatic(request, response, url.pathname)
    return sendJson(response, 405, { error: '方法不支持' })
  } catch (error) {
    return sendJson(response, 400, { error: error instanceof Error ? error.message : '请求处理失败' })
  }
}).listen(port(), '0.0.0.0', () => {
  console.log(`NodeFlow cloud API listening on :${port()}`)
})
