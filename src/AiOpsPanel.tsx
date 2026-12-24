import type { AiDecision, AiInsight, AiOpsSummary, AiSeverity } from './aiOps'
import './ai-ops.css'

export type AiOpsPanelProps = {
  insights: AiInsight[]
  decisions: AiDecision[]
  summary: AiOpsSummary
  onAcknowledge: (id: string) => void
  onResolve: (id: string) => void
  onRunDecision: (decision: AiDecision) => void
  onRefresh: () => void
}

const severityLabels: Record<AiSeverity, string> = { critical: '严重', warning: '需关注', info: '提示' }
const statusLabels: Record<AiInsight['status'], string> = { open: '待处理', acknowledged: '已确认', resolved: '已处理' }

export default function AiOpsPanel({
  insights,
  decisions,
  summary,
  onAcknowledge,
  onResolve,
  onRunDecision,
  onRefresh,
}: AiOpsPanelProps) {
  const decisionByInsight = new Map(decisions.map((decision) => [decision.insightId, decision]))
  const activeInsights = insights.filter((insight) => insight.status !== 'resolved')

  return (
    <section className="ai-ops" aria-label="AI 运维助手">
      <header className="ai-ops-header">
        <div>
          <div className="eyebrow">AI OPERATIONS <span>·</span> 异常监听与处理</div>
          <h1>AI 运维助手</h1>
          <p>基于节点指标与事件的本地规则推理，协助判断异常原因与处理顺序；不会自动改动真实设备。</p>
        </div>
        <button type="button" className="button secondary" onClick={onRefresh}>重新分析</button>
      </header>

      <div className="ai-ops-summary">
        <div className="ai-ops-metric critical"><span>严重</span><strong>{summary.critical}</strong></div>
        <div className="ai-ops-metric warning"><span>需关注</span><strong>{summary.warning}</strong></div>
        <div className="ai-ops-metric watch"><span>自动观察</span><strong>{summary.autoWatch}</strong></div>
        <div className="ai-ops-metric manual"><span>需人工确认</span><strong>{summary.manualRequired}</strong></div>
        <p className="ai-ops-headline">{summary.headline}</p>
      </div>

      <div className="ai-ops-grid">
        <div className="ai-ops-column">
          <div className="ai-ops-column-head"><h2>异常洞察</h2><span>{activeInsights.length} 项</span></div>
          {activeInsights.length === 0 && <div className="ai-ops-empty">当前未发现需要 AI 介入的异常</div>}
          <div className="ai-ops-list">
            {activeInsights.map((insight) => {
              const decision = decisionByInsight.get(insight.id)
              return (
                <article key={insight.id} className={`ai-ops-insight-card ${insight.severity}`} aria-label={`${insight.nodeName} ${insight.title}`}>
                  <div className="ai-ops-card-top">
                    <span className={`ai-ops-severity ${insight.severity}`}>{severityLabels[insight.severity]}</span>
                    <span className="ai-ops-node">{insight.nodeId}</span>
                    <span className={`ai-ops-status ${insight.status}`}>{statusLabels[insight.status]}</span>
                  </div>
                  <h3>{insight.title}</h3>
                  <p>{insight.summary}</p>
                  <div className="ai-ops-evidence">
                    {insight.evidence.map((item, index) => <span key={`${insight.id}:${index}`}>{item}</span>)}
                  </div>
                  <div className="ai-ops-card-foot">
                    <span>置信度 {Math.round(insight.confidence * 100)}%</span>
                    <div className="ai-ops-card-actions">
                      <button type="button" className="ai-ops-mini-button" disabled={insight.status !== 'open'} onClick={() => onAcknowledge(insight.id)}>确认</button>
                      <button type="button" className="ai-ops-mini-button primary" onClick={() => onResolve(insight.id)}>已处理</button>
                    </div>
                  </div>
                  {decision && (
                    <button type="button" className="ai-ops-insight-action" onClick={() => onRunDecision(decision)}>
                      {decision.label}{decision.requiresConfirmation ? ' · 需人工确认' : ''}
                    </button>
                  )}
                </article>
              )
            })}
          </div>
        </div>

        <div className="ai-ops-column">
          <div className="ai-ops-column-head"><h2>处理建议队列</h2><span>{decisions.length} 项</span></div>
          {decisions.length === 0 && <div className="ai-ops-empty">暂无待执行建议</div>}
          <div className="ai-ops-list">
            {decisions.map((decision) => (
              <article key={decision.id} className={`ai-ops-decision-card ${decision.priority}`} aria-label={`${decision.nodeName} ${decision.label}`}>
                <div className="ai-ops-card-top">
                  <span className={`ai-ops-priority ${decision.priority}`}>{decision.priority === 'high' ? '高优先' : decision.priority === 'medium' ? '中优先' : '低优先'}</span>
                  <span className="ai-ops-node">{decision.nodeId}</span>
                  {decision.requiresConfirmation && <span className="ai-ops-confirm-tag">需人工确认</span>}
                </div>
                <h3>{decision.label}</h3>
                <p>{decision.reason}</p>
                <div className="ai-ops-card-foot">
                  <span>{decision.nodeName}</span>
                  <button type="button" className="ai-ops-decision-run" onClick={() => onRunDecision(decision)}>执行建议</button>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
