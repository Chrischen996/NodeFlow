import type { WorkbenchNodeRecord, WorkbenchService, WorkbenchServiceHealth } from './WorkbenchCanvas'

export type NodeDetailsCardProps = {
  node: WorkbenchNodeRecord
  runningActions: Record<string, boolean>
  onRestart: (node: WorkbenchNodeRecord, service: WorkbenchService, trigger: HTMLButtonElement) => void
  className?: string
  titleId?: string
}

const serviceLabels: Record<WorkbenchService, string> = { pi: 'Pi Node', docker: 'Docker Engine', vpn: 'OpenConnect' }
const healthLabels: Record<WorkbenchServiceHealth, string> = { healthy: '正常', warning: '需关注', offline: '离线', unknown: '未知' }

export function NodeDetailsCard({ node, runningActions, onRestart, className, titleId }: NodeDetailsCardProps) {
  const services: [WorkbenchService, WorkbenchServiceHealth, string][] = [
    ['pi', node.pi, node.pi === 'unknown' ? '主机离线，状态未知' : `Pi Node ${node.version === '—' ? '' : `v${node.version}`}`.trim()],
    ['docker', node.docker, node.docker === 'unknown' ? '主机离线，状态未知' : node.docker === 'offline' ? '引擎无法连接' : node.disk >= 80 ? '磁盘空间偏高' : '容器引擎可用'],
    ['vpn', node.vpn, node.vpn === 'unknown' ? '主机离线，状态未知' : node.vpn === 'offline' ? '隧道连接中断' : `延迟 ${node.latency} ms · 抖动 ${node.jitter} ms`],
  ]
  const stutterRisk = node.health !== 'offline' && (node.latency > 100 || node.loss > 3 || node.cpu >= 85)
  const stutterWatch = node.health !== 'offline' && !stutterRisk && (node.latency > 70 || node.jitter > 20 || node.cpu >= 75)
  const stutterLabel = node.health === 'offline' ? '暂时无法评估卡顿' : stutterRisk ? '检测到卡顿风险' : stutterWatch ? '运行基本稳定，建议观察' : '运行流畅，未见明显卡顿'
  const stutterTone = node.health === 'offline' ? 'offline' : stutterRisk ? 'warning' : stutterWatch ? 'watch' : 'healthy'

  return (
    <div className={`workbench-detail-node${className ? ` ${className}` : ''}`} role="group" aria-label={`${node.name}主机和服务详情`}>
      <header className="workbench-detail-header">
        <span><small>当前选中电脑 · {node.id}</small><strong id={titleId}>{node.name}</strong></span>
        <span className={`workbench-node-status ${node.health}`}>{healthLabels[node.health]}</span>
      </header>
      <div className="workbench-detail-meta">{node.location} · 在线时长 {node.uptime}</div>
      {node.health === 'offline' ? (
        <div className="workbench-detail-offline"><strong>暂时无法获取主机数据</strong><span>最近一次心跳约 18 分钟前</span></div>
      ) : (
        <div className="workbench-resource-grid">
          {([['CPU', node.cpu], ['内存', node.memory], ['磁盘', node.disk]] as const).map(([label, value]) => (
            <div className="workbench-resource" key={label}>
              <span><small>{label}</small><strong className={value >= 80 ? 'warning' : ''}>{value}%</strong></span>
              <i><b className={value >= 80 ? 'warning' : ''} style={{ width: `${value}%` }} /></i>
            </div>
          ))}
          <div className={`workbench-stutter ${stutterTone}`}><strong>{stutterLabel}</strong><span>延迟 {node.latency} ms · 抖动 {node.jitter} ms · 丢包 {node.loss}%</span></div>
        </div>
      )}
      <div className="workbench-detail-services">
        <div className="workbench-detail-section-title"><strong>服务与操作</strong><small>重启动作仅为本地演示</small></div>
        {services.map(([service, status, subtitle]) => {
          const running = Boolean(runningActions[`${node.id}:${service}`])
          return (
            <div className="workbench-detail-service" key={service}>
              <span className={`workbench-service-dot ${status}`} />
              <span className="workbench-detail-service-copy"><strong>{serviceLabels[service]}</strong><small>{subtitle}</small></span>
              <span className={`workbench-service-state ${status}`}>{healthLabels[status]}</span>
              <button
                type="button"
                className="workbench-restart-button nodrag nopan"
                disabled={node.health === 'offline' || running}
                onClick={(event) => { event.stopPropagation(); onRestart(node, service, event.currentTarget) }}
                aria-label={`${serviceLabels[service]} 模拟重启`}
              >{running ? '模拟中…' : '模拟重启'}</button>
            </div>
          )
        })}
      </div>
      <footer className="workbench-detail-footer"><i />采集器等待接入 · 不会控制真实设备</footer>
    </div>
  )
}
