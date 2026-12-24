import { createConnection } from 'node:net'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'

const AGENT_VERSION = '0.1.0'
export { AGENT_VERSION }

function socketPath() {
  const configured = process.env.DOCKER_HOST
  if (configured) {
    if (configured.startsWith('npipe://')) return configured.replace(/^npipe:\/\//, '').replace(/\//g, '\\')
    if (configured.startsWith('unix://')) return configured.slice('unix://'.length)
    return configured
  }
  if (process.platform === 'win32') return '\\\\.\\pipe\\docker_engine'
  const userSocket = `${homedir()}/.docker/run/docker.sock`
  if (existsSync(userSocket)) return userSocket
  return '/var/run/docker.sock'
}

function requestDocker(path, method = 'GET') {
  const isPipe = process.platform === 'win32'
  const target = socketPath()
  if (!isPipe && !existsSync(target)) {
    return Promise.reject(new Error('docker socket unavailable'))
  }
  return new Promise((resolve, reject) => {
    const socket = createConnection(isPipe ? target : { path: target })
    const started = Date.now()
    let raw = ''
    let statusCode = 0
    socket.setTimeout(2500)
    socket.on('connect', () => {
      socket.write(`${method} ${path} HTTP/1.1\r\nHost: docker\r\nConnection: close\r\n\r\n`)
    })
    socket.on('data', (chunk) => {
      raw += chunk.toString('utf8')
      if (!statusCode && raw.startsWith('HTTP/')) {
        statusCode = Number(raw.slice(9, 12)) || 0
      }
    })
    socket.on('timeout', () => socket.destroy(new Error('docker socket timeout')))
    socket.on('error', reject)
    socket.on('end', () => {
      const body = raw.split('\r\n\r\n').slice(1).join('\r\n\r\n')
      resolve({ statusCode, body, pingMs: Date.now() - started })
    })
  })
}

async function safeJson(path) {
  const response = await requestDocker(path)
  if (response.statusCode < 200 || response.statusCode >= 300) return null
  try {
    return JSON.parse(response.body)
  } catch {
    return null
  }
}

export async function collectDocker() {
  const fallback = {
    status: 'offline',
    detail: 'docker socket unavailable',
    pingMs: null,
    containers: 0,
    running: 0,
    stopped: 0,
    available: false,
  }
  let ping
  try {
    ping = await requestDocker('/_ping')
  } catch (error) {
    return { ...fallback, detail: error.message }
  }
  if (ping.statusCode < 200 || ping.statusCode >= 300) {
    return { ...fallback, detail: `docker ping returned ${ping.statusCode}`, pingMs: ping.pingMs }
  }

  const [version, list, stats] = await Promise.all([
    safeJson('/version').catch(() => null),
    safeJson('/containers/json?all=1').catch(() => null),
    safeJson('/system/stats?stream=0').catch(() => null),
  ])
  const containers = Array.isArray(list) ? list : []
  const running = containers.filter((item) => item.State === 'running').length
  const stopped = containers.length - running
  const unhealthy = containers.filter((item) => String(item.Status ?? '').includes('unhealthy')).length
  let status = 'healthy'
  let detail = `Docker ${version?.Version ?? 'engine'} · ${running} running`
  if (unhealthy > 0) {
    status = 'warning'
    detail = `${unhealthy} container unhealthy`
  } else if (stats?.MemTotal) {
    const used = Number(stats.MemUsed ?? 0)
    const total = Number(stats.MemTotal ?? 1)
    if (total > 0 && used / total > 0.9) {
      status = 'warning'
      detail = 'Docker memory usage above 90%'
    }
  }
  return {
    status,
    detail,
    pingMs: ping.pingMs,
    containers: containers.length,
    running,
    stopped,
    available: true,
    rawContainers: containers,
  }
}
