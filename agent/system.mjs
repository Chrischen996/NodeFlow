import { execFile } from 'node:child_process'
import { readFileSync, statfsSync } from 'node:fs'
import { cpus, freemem, loadavg, platform, totalmem } from 'node:os'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

function percent(value) {
  if (!Number.isFinite(value)) return null
  return Math.round(Math.min(100, Math.max(0, value)))
}

function readProcCpu() {
  try {
    const lines = readFileSync('/proc/stat', 'utf8').split('\n')
    const fields = lines[0].trim().split(/\s+/).slice(1).map(Number)
    const idle = (fields[3] ?? 0) + (fields[4] ?? 0)
    const total = fields.reduce((sum, item) => sum + item, 0)
    return { idle, total }
  } catch {
    return null
  }
}

let previousCpu = readProcCpu()

function cpuUsage() {
  if (platform() === 'linux') {
    const current = readProcCpu()
    if (current && previousCpu) {
      const totalDelta = current.total - previousCpu.total
      const idleDelta = current.idle - previousCpu.idle
      previousCpu = current
      if (totalDelta > 0) return percent((1 - idleDelta / totalDelta) * 100)
    }
    previousCpu = current
  }
  const cores = Math.max(1, cpus().length)
  return percent((loadavg()[0] / cores) * 100)
}

function memoryUsage() {
  if (platform() === 'linux') {
    try {
      const lines = readFileSync('/proc/meminfo', 'utf8').split('\n')
      const get = (name) => {
        const line = lines.find((item) => item.startsWith(`${name}:`))
        return Number(line?.split(/\s+/)[1] ?? 0)
      }
      const total = get('MemTotal')
      const available = get('MemAvailable') || get('MemFree') + get('Buffers') + get('Cached')
      if (total > 0) return percent((1 - available / total) * 100)
    } catch {
      // fall through to os totalmem
    }
  }
  return percent((1 - freemem() / totalmem()) * 100)
}

async function diskUsage() {
  try {
    const stats = statfsSync(platform() === 'win32' ? 'C:\\' : '/')
    const total = stats.blocks * stats.bsize
    const available = stats.bavail * stats.bsize
    if (total > 0) return percent((1 - available / total) * 100)
  } catch {
    // fall through to platform command
  }
  try {
    if (platform() === 'darwin') {
      const { stdout } = await execFileAsync('df', ['-P', '/'], { timeout: 2000 })
      const parts = stdout.trim().split('\n').at(-1)?.split(/\s+/)
      if (parts && Number(parts[1]) > 0) return percent((Number(parts[4]) / Number(parts[1])) * 100)
    } else if (platform() === 'win32') {
      const { stdout } = await execFileAsync('wmic', ['logicaldisk', 'where', "DeviceID='C:'", 'get', 'Size,FreeSpace'], { timeout: 3000 })
      const numbers = stdout.match(/\d+/g)?.map(Number) ?? []
      if (numbers.length >= 2) return percent((1 - numbers[0] / numbers[1]) * 100)
    }
  } catch {
    // unavailable
  }
  return null
}

export async function collectSystem() {
  const [disk] = await Promise.all([diskUsage()])
  let uptimeSeconds = 0
  try {
    const { stdout } = await execFileAsync('sysctl', ['-n', 'kern.boottime'], { timeout: 2000 })
    const match = stdout.match(/sec\s*=\s*(\d+)/)
    if (match) uptimeSeconds = Math.max(0, Math.floor(Date.now() / 1000) - Number(match[1]))
  } catch {
    uptimeSeconds = 0
  }
  return {
    cpu: cpuUsage() ?? 0,
    memory: memoryUsage() ?? 0,
    disk: disk ?? 0,
    platform: platform(),
    arch: process.arch,
    uptimeSeconds,
  }
}
