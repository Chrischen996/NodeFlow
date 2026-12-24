export function collectPi(docker) {
  const keyword = (process.env.PI_CONTAINER || 'pi').toLowerCase()
  if (!docker?.available) {
    return { status: 'unknown', detail: 'Docker engine unavailable', version: null }
  }
  const containers = Array.isArray(docker.rawContainers) ? docker.rawContainers : []
  const matched = containers.find((item) => {
    const names = Array.isArray(item.Names) ? item.Names.join(' ') : String(item.Name ?? '')
    const image = String(item.Image ?? '')
    return names.toLowerCase().includes(keyword) || image.toLowerCase().includes(keyword)
  })
  if (!matched) {
    return { status: 'offline', detail: `container matching "${keyword}" not found`, version: null }
  }
  if (matched.State !== 'running') {
    return { status: 'warning', detail: `container state: ${matched.State}`, version: null }
  }
  const statusText = String(matched.Status ?? '')
  if (statusText.includes('unhealthy')) {
    return { status: 'warning', detail: 'container health: unhealthy', version: null }
  }
  const image = String(matched.Image ?? '')
  const version = image.split(':').at(-1) || null
  return { status: 'healthy', detail: `container running (${statusText || 'up'})`, version }
}
