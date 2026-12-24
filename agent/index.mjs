import { AGENT_VERSION, collectDocker } from './docker.mjs'
import { collectPi } from './pi.mjs'
import { collectSystem } from './system.mjs'
import { collectVpn } from './vpn.mjs'

const nodeId = process.env.NODE_ID
const deviceToken = process.env.DEVICE_TOKEN
const cloudUrl = process.env.CLOUD_URL || 'http://127.0.0.1:8787/api/ingest'
const intervalMs = Math.max(1000, Number(process.env.INTERVAL_MS) || 5000)

if (!nodeId || !deviceToken) {
  console.error('NODE_ID and DEVICE_TOKEN are required')
  process.exit(1)
}

let running = true
let timer = null

function stripDockerInternals(docker) {
  const { rawContainers, ...rest } = docker
  return rest
}

async function collectSnapshot() {
  const [docker, system, vpn] = await Promise.all([
    collectDocker(),
    collectSystem(),
    collectVpn(),
  ])
  return {
    nodeId,
    nodeName: process.env.NODE_NAME || nodeId,
    location: process.env.LOCATION || '未设置',
    timestamp: new Date().toISOString(),
    cpu: system.cpu,
    memory: system.memory,
    disk: system.disk,
    latency: Number(process.env.LATENCY_MS) || 0,
    jitter: Number(process.env.JITTER_MS) || 0,
    loss: Number(process.env.LOSS_PERCENT) || 0,
    docker: stripDockerInternals(docker),
    pi: collectPi(docker),
    vpn,
    host: {
      platform: system.platform,
      arch: system.arch,
      uptimeSeconds: system.uptimeSeconds,
    },
    agentVersion: AGENT_VERSION,
  }
}

async function reportOnce() {
  try {
    const snapshot = await collectSnapshot()
    const response = await fetch(cloudUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${deviceToken}`,
      },
      body: JSON.stringify(snapshot),
      signal: AbortSignal.timeout(8000),
    })
    if (response.status === 401 || response.status === 403) {
      console.error(`device token rejected for ${nodeId} (${response.status})`)
      stop(1)
      return
    }
    if (!response.ok) {
      console.error(`ingest failed for ${nodeId}: HTTP ${response.status}`)
      return
    }
    console.log(`[${new Date().toISOString()}] ${nodeId} reported: docker=${snapshot.docker.status} pi=${snapshot.pi.status} vpn=${snapshot.vpn.status}`)
  } catch (error) {
    console.error(`report failed for ${nodeId}: ${error.message}`)
  }
}

function stop(code = 0) {
  if (!running) return
  running = false
  if (timer) clearTimeout(timer)
  process.exitCode = code
}

process.on('SIGINT', () => stop())
process.on('SIGTERM', () => stop())

async function loop() {
  while (running) {
    await reportOnce()
    if (!running) break
    await new Promise((resolve) => {
      timer = setTimeout(resolve, intervalMs)
    })
    timer = null
  }
}

loop()
