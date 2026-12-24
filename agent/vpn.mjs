import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

function defaultKeywords() {
  return ['openconnect', 'csco_vpn', 'vpnagent', 'anyconnect']
}

export async function collectVpn() {
  const keywords = (process.env.VPN_PROCESS || defaultKeywords().join(','))
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
  const command = process.platform === 'win32' ? 'tasklist' : 'ps'
  const args = process.platform === 'win32' ? [] : ['axo', 'command']
  try {
    const { stdout } = await execFileAsync(command, args, { timeout: 2000, maxBuffer: 1024 * 1024 })
    const matched = stdout
      .split('\n')
      .filter((line) => {
        const lower = line.toLowerCase()
        return keywords.some((keyword) => lower.includes(keyword))
      })
      .filter((line) => !line.includes('grep') && !line.includes('agent/vpn.mjs'))
    if (matched.length > 0) {
      return { status: 'healthy', detail: `VPN process detected: ${matched[0].trim().slice(0, 80)}` }
    }
    return { status: 'offline', detail: 'no OpenConnect process detected' }
  } catch (error) {
    return { status: 'warning', detail: `process check failed: ${error.message}` }
  }
}
