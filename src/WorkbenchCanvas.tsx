import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
  type OnSelectionChangeFunc,
} from '@xyflow/react'
import { NodeDetailsCard } from './NodeDetailsCard'

export type WorkbenchHealth = 'healthy' | 'warning' | 'offline'
export type WorkbenchServiceHealth = WorkbenchHealth | 'unknown'
export type WorkbenchService = 'pi' | 'docker' | 'vpn'
type WorkbenchEdgeStatus = WorkbenchHealth | 'flow'
type WorkbenchEdge = Edge<{ status: WorkbenchEdgeStatus }> & {
  type: 'smoothstep'
  pathOptions?: { stepPosition?: number }
}

export type WorkbenchNodeRecord = {
  id: string
  name: string
  location: string
  host: string
  health: WorkbenchHealth
  pi: WorkbenchServiceHealth
  docker: WorkbenchServiceHealth
  vpn: WorkbenchServiceHealth
  cpu: number
  memory: number
  disk: number
  latency: number
  jitter: number
  loss: number
  uptime: string
  version: string
}

export type WorkbenchEvent = {
  nodeId: string
  nodeName: string
  title: string
  detail: string
  time: string
  tone: WorkbenchHealth
}

export type WorkbenchOperation = {
  nodeId: string
  nodeName: string
  serviceName: string
  time: string
  state: 'running' | 'success' | 'failed'
}

type RestartHandler = (node: WorkbenchNodeRecord, service: WorkbenchService, trigger: HTMLButtonElement) => void
type OpenNodeHandler = (node: WorkbenchNodeRecord, trigger: HTMLElement) => void
type HostNodeData = Record<string, unknown> & WorkbenchNodeRecord & {
  selected: boolean
}
type CollectorNodeData = Record<string, unknown> & { online: number; total: number; services: number; alerts: number }
type DetailNodeData = Record<string, unknown> & {
  node: WorkbenchNodeRecord
  runningActions: Record<string, boolean>
  onRestart: RestartHandler
}
type AlertNodeData = Record<string, unknown> & { events: WorkbenchEvent[]; onSelect: (id: string) => void }
type ActivityNodeData = Record<string, unknown> & { operations: WorkbenchOperation[] }
type HostNode = Node<HostNodeData, 'host'>
type CollectorNode = Node<CollectorNodeData, 'collector'>
type DetailNode = Node<DetailNodeData, 'detail'>
type AlertNode = Node<AlertNodeData, 'alerts'>
type ActivityNode = Node<ActivityNodeData, 'activity'>
type WorkbenchGraphNode = HostNode | CollectorNode | DetailNode | AlertNode | ActivityNode

const healthLabels: Record<WorkbenchServiceHealth, string> = { healthy: '正常', warning: '需关注', offline: '离线', unknown: '未知' }
const healthColors: Record<WorkbenchHealth, string> = { healthy: '#63cba4', warning: '#e1aa56', offline: '#df7b81' }
const healthSeverity: Record<WorkbenchHealth, number> = { healthy: 0, warning: 1, offline: 2 }
const edgeStatusOrder: WorkbenchEdgeStatus[] = ['healthy', 'warning', 'offline', 'flow']
const edgeStatusMeta: Record<WorkbenchEdgeStatus, { label: string; color: string; labelColor: string; hint: string }> = {
  healthy: { label: '正常', color: healthColors.healthy, labelColor: '#b9e4d3', hint: '只看正常状态连线' },
  warning: { label: '异常', color: healthColors.warning, labelColor: '#f0d29b', hint: '只看异常与需关注连线' },
  offline: { label: '连接中断', color: healthColors.offline, labelColor: '#f1b1b6', hint: '只看离线与心跳中断连线' },
  flow: { label: '流程', color: '#7189ce', labelColor: '#c6d3fa', hint: '只看详情与操作流程连线' },
}

function createNodes(
  records: WorkbenchNodeRecord[],
  selectedId: string,
  runningActions: Record<string, boolean>,
  events: WorkbenchEvent[],
  operations: WorkbenchOperation[],
  onRestart: RestartHandler,
  onSelect: (id: string) => void,
): WorkbenchGraphNode[] {
  const positions = [
    { x: 160, y: 340 },
    { x: 760, y: 340 },
    { x: 1360, y: 340 },
    { x: 460, y: 590 },
    { x: 1060, y: 590 },
    { x: 1660, y: 590 },
  ]
  const selected = records.find((record) => record.id === selectedId) ?? records[0]
  const onlineRecords = records.filter((record) => record.health !== 'offline')

  return [
    {
      id: 'collector',
      type: 'collector',
      position: { x: 785, y: 100 },
      data: {
        online: onlineRecords.length,
        total: records.length,
        services: onlineRecords.reduce((count, record) => count + [record.pi, record.docker, record.vpn].filter((status) => status !== 'offline' && status !== 'unknown').length, 0),
        alerts: events.length,
      },
      draggable: true,
      selectable: false,
    },
    ...records.map((record, index) => ({
      id: record.id,
      type: 'host' as const,
      position: positions[index] ?? { x: 380 + (index % 2) * 370, y: 115 + Math.floor(index / 2) * 220 },
      data: { ...record, selected: record.id === selectedId },
      draggable: true,
      selected: record.id === selectedId,
    })),
    {
      id: 'selected-detail',
      type: 'detail',
      position: { x: 600, y: 870 },
      data: { node: selected, runningActions, onRestart },
      draggable: true,
      selectable: false,
    },
    {
      id: 'recent-alerts',
      type: 'alerts',
      position: { x: 100, y: 870 },
      data: { events, onSelect },
      draggable: true,
      selectable: false,
    },
    {
      id: 'recent-operations',
      type: 'activity',
      position: { x: 1250, y: 983 },
      data: { operations },
      draggable: true,
      selectable: false,
    },
  ]
}

function createEdges(records: WorkbenchNodeRecord[], selectedId: string, events: WorkbenchEvent[]): WorkbenchEdge[] {
  const reportEdges = records.map((record) => {
    const meta = edgeStatusMeta[record.health]
    return {
      id: `report-${record.id}`,
      source: record.id,
      target: 'collector',
      sourceHandle: 'report',
      targetHandle: 'receive',
      type: 'smoothstep' as const,
      pathOptions: { stepPosition: 0 },
      animated: true,
      interactionWidth: 26,
      data: { status: record.health },
      className: `workbench-edge workbench-edge-${record.health}`,
      label: record.health === 'offline' ? '心跳中断' : record.health === 'warning' ? '状态需关注' : '状态上报',
      markerEnd: { type: MarkerType.ArrowClosed, color: meta.color },
      style: { stroke: meta.color },
      labelBgStyle: { fill: '#192638', fillOpacity: 0.96, stroke: meta.color, strokeOpacity: 0.5 },
      labelStyle: { fill: meta.labelColor },
    }
  })
  const alertTones = new Map<string, WorkbenchHealth>()
  for (const event of events) {
    const current = alertTones.get(event.nodeId)
    if (current === undefined || healthSeverity[event.tone] > healthSeverity[current]) {
      alertTones.set(event.nodeId, event.tone)
    }
  }
  const alertEdges = [...alertTones].map(([nodeId, tone]) => {
    const meta = edgeStatusMeta[tone]
    return {
      id: `alert-${nodeId}`,
      source: nodeId,
      target: 'recent-alerts',
      sourceHandle: 'inspect',
      targetHandle: 'events-in',
      type: 'smoothstep' as const,
      pathOptions: { stepPosition: 1 },
      animated: true,
      interactionWidth: 26,
      data: { status: tone },
      className: `workbench-edge workbench-edge-${tone}`,
      label: tone === 'offline' ? '连接中断' : tone === 'warning' ? '异常事件' : '状态事件',
      markerEnd: { type: MarkerType.ArrowClosed, color: meta.color },
      style: { stroke: meta.color, strokeDasharray: '5 5' },
      labelBgStyle: { fill: '#192638', fillOpacity: 0.96, stroke: meta.color, strokeOpacity: 0.5 },
      labelStyle: { fill: meta.labelColor },
    }
  })

  return [
    ...reportEdges,
    {
      id: 'selected-host-detail',
      source: selectedId,
      target: 'selected-detail',
      sourceHandle: 'inspect',
      targetHandle: 'detail-in',
      type: 'smoothstep' as const,
      pathOptions: { stepPosition: 1 },
      animated: true,
      interactionWidth: 26,
      data: { status: 'flow' },
      className: 'workbench-edge workbench-edge-flow',
      label: '查看主机与服务',
      markerEnd: { type: MarkerType.ArrowClosed, color: '#8199ed' },
      style: { stroke: '#7189ce' },
      labelBgStyle: { fill: '#192638', fillOpacity: 0.96, stroke: edgeStatusMeta.flow.color, strokeOpacity: 0.5 },
      labelStyle: { fill: edgeStatusMeta.flow.labelColor },
    },
    {
      id: 'detail-operations',
      source: 'selected-detail',
      target: 'recent-operations',
      sourceHandle: 'activity-out',
      targetHandle: 'activity-in',
      type: 'smoothstep' as const,
      animated: true,
      interactionWidth: 26,
      data: { status: 'flow' },
      className: 'workbench-edge workbench-edge-flow',
      label: '重启操作记录',
      markerEnd: { type: MarkerType.ArrowClosed, color: '#8199ed' },
      style: { stroke: '#7189ce' },
      labelBgStyle: { fill: '#192638', fillOpacity: 0.96, stroke: edgeStatusMeta.flow.color, strokeOpacity: 0.5 },
      labelStyle: { fill: edgeStatusMeta.flow.labelColor },
    },
    ...alertEdges,
  ]
}

function HostNodeView({ data }: NodeProps<HostNode>) {
  const serviceStatuses: [string, WorkbenchServiceHealth][] = [
    ['Pi Node', data.pi],
    ['Docker', data.docker],
    ['OpenConnect', data.vpn],
  ]
  const networkHealth: WorkbenchHealth = data.health === 'offline'
    ? 'offline'
    : data.latency > 100 || data.jitter > 30 || data.loss > 3 ? 'warning' : 'healthy'

  return (
    <div className={`workbench-host-node ${data.health} ${data.selected ? 'selected' : ''}`} role="group" aria-label={`${data.name}, ${data.id}, ${healthLabels[data.health]}`}>
      <Handle type="source" id="report" position={Position.Top} isConnectable={false} className="workbench-node-port source" />
      <Handle type="source" id="inspect" position={Position.Bottom} isConnectable={false} className="workbench-node-port inspect" />
      <header className="workbench-host-header">
        <span className="workbench-host-icon" aria-hidden="true">⌘</span>
        <span className="workbench-host-heading"><small>{data.id}</small><strong>{data.name}</strong></span>
        <span className={`workbench-node-status ${data.health}`}>{healthLabels[data.health]}</span>
      </header>
      <div className="workbench-host-meta">{data.location}<span>·</span>{data.host}</div>
      <div className="workbench-service-pills" aria-label="服务状态">
        {serviceStatuses.map(([name, status]) => <span key={name} className={`workbench-service-pill ${status}`} role="status" aria-label={`${name}：${healthLabels[status]}`}><i aria-hidden="true" />{name}<small>{healthLabels[status]}</small></span>)}
      </div>
      <div className="workbench-metrics">
        <span><small>CPU</small><strong>{data.health === 'offline' ? '—' : `${data.cpu}%`}</strong></span>
        <span><small>内存</small><strong>{data.health === 'offline' ? '—' : `${data.memory}%`}</strong></span>
        <span><small>磁盘</small><strong>{data.health === 'offline' ? '—' : `${data.disk}%`}</strong></span>
        <span className={`workbench-network ${networkHealth}`}><small>网络 / 丢包</small><strong>{data.health === 'offline' ? '无数据' : `${data.latency} ms · ${data.loss}%`}</strong></span>
      </div>
    </div>
  )
}

function CollectorNodeView({ data }: NodeProps<CollectorNode>) {
  return (
    <div className="workbench-collector-node" role="group" aria-label={`NodeFlow 集群采集入口，${data.online}台在线，共${data.total}台`}>
      <Handle type="target" id="receive" position={Position.Bottom} isConnectable={false} className="workbench-node-port target" />
      <span className="workbench-collector-icon" aria-hidden="true">⌁</span>
      <small>集群状态工作流</small>
      <strong>NodeFlow 工作台</strong>
      <span className="workbench-collector-count"><b>{data.online}</b> / {data.total} 台在线</span>
      <span className="workbench-collector-stats">服务已响应 {data.services} 项 · 待处理异常 {data.alerts} 项</span>
      <span className="workbench-collector-note">各电脑上报状态，工作台汇总资源、服务和网络质量</span>
    </div>
  )
}

function DetailNodeView({ data }: NodeProps<DetailNode>) {
  return (
    <>
      <Handle type="target" id="detail-in" position={Position.Top} isConnectable={false} className="workbench-node-port target" />
      <Handle type="source" id="activity-out" position={Position.Right} isConnectable={false} className="workbench-node-port source" />
      <NodeDetailsCard node={data.node} runningActions={data.runningActions} onRestart={data.onRestart} />
    </>
  )
}

function AlertsNodeView({ data }: NodeProps<AlertNode>) {
  return (
    <div className="workbench-activity-node workbench-alerts-node" role="group" aria-label="最近异常事件">
      <Handle type="target" id="events-in" position={Position.Top} isConnectable={false} className="workbench-node-port target" />
      <header className="workbench-activity-header"><span><small>异常流</small><strong>最近告警</strong></span><b>{data.events.length}</b></header>
      <div className="workbench-alert-list">
        {data.events.map((event) => (
          <button type="button" key={`${event.nodeId}-${event.time}`} className="workbench-alert-item nodrag nopan" onClick={(clickEvent) => { clickEvent.stopPropagation(); data.onSelect(event.nodeId) }}>
            <span className={`workbench-alert-icon ${event.tone}`}>!</span>
            <span><strong>{event.title}</strong><small>{event.nodeId} · {event.time}</small></span>
          </button>
        ))}
      </div>
    </div>
  )
}

function ActivityNodeView({ data }: NodeProps<ActivityNode>) {
  return (
    <div className="workbench-activity-node" role="group" aria-label="最近重启操作记录">
      <Handle type="target" id="activity-in" position={Position.Left} isConnectable={false} className="workbench-node-port target" />
      <header className="workbench-activity-header"><span><small>操作流</small><strong>最近重启</strong></span><b>演示</b></header>
      {data.operations.length === 0 ? (
        <div className="workbench-activity-empty">还没有操作记录。可从电脑详情节点发起服务重启。</div>
      ) : (
        <div className="workbench-operation-list">
          {data.operations.slice(0, 5).map((operation) => (
            <div className="workbench-operation-item" key={`${operation.nodeId}-${operation.time}`}>
              <span className={`workbench-operation-state ${operation.state}`}>{operation.state === 'running' ? '进行中' : operation.state === 'success' ? '完成' : '失败'}</span>
              <span><strong>{operation.nodeName} · {operation.serviceName}</strong><small>{operation.nodeId} · {operation.time}</small></span>
            </div>
          ))}
        </div>
      )}
      <footer className="workbench-detail-footer"><i />当前仅记录前端模拟流程</footer>
    </div>
  )
}

const nodeTypes: NodeTypes = {
  host: memo(HostNodeView),
  collector: memo(CollectorNodeView),
  detail: memo(DetailNodeView),
  alerts: memo(AlertsNodeView),
  activity: memo(ActivityNodeView),
}

export default function WorkbenchCanvas({
  records,
  selectedId,
  events,
  operations,
  runningActions,
  onSelect,
  onOpenNode,
  onRestart,
}: {
  records: WorkbenchNodeRecord[]
  selectedId: string
  events: WorkbenchEvent[]
  operations: WorkbenchOperation[]
  runningActions: Record<string, boolean>
  onSelect: (id: string) => void
  onOpenNode: OpenNodeHandler
  onRestart: RestartHandler
}) {
  const initialNodes = useMemo(() => createNodes(records, selectedId, runningActions, events, operations, onRestart, onSelect), [])
  const [graphNodes, setGraphNodes, onNodesChange] = useNodesState<WorkbenchGraphNode>(initialNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState<WorkbenchEdge>(createEdges(records, selectedId, events))
  const [activeEdgeStatus, setActiveEdgeStatus] = useState<WorkbenchEdgeStatus | null>(null)
  const edgeStatusCounts = useMemo(() => {
    const counts: Record<WorkbenchEdgeStatus, number> = { healthy: 0, warning: 0, offline: 0, flow: 0 }
    for (const edge of edges) {
      const status = edge.data?.status
      if (status) counts[status] += 1
    }
    return counts
  }, [edges])
  // SelectionListener reruns its effect when this callback changes.
  const handleSelectionChange = useCallback<OnSelectionChangeFunc<WorkbenchGraphNode>>(({ nodes: selectedNodes }) => {
    const selectedHost = selectedNodes.find((node) => node.type === 'host')
    if (selectedHost) onSelect(selectedHost.id)
  }, [onSelect])
  const viewportWidth = typeof window === 'undefined' ? 1400 : window.innerWidth
  const viewportHeight = typeof window === 'undefined' ? 900 : window.innerHeight
  const isMobile = viewportWidth <= 760
  const canvasWidth = viewportWidth <= 760 ? viewportWidth : viewportWidth - 256
  const zoom = isMobile ? 0.72 : Math.max(0.35, Math.min(0.69, (canvasWidth - 96) / 1860, (viewportHeight - 170) / 1126))
  const treeTopInset = isMobile ? 80 : 104
  const initialViewport = isMobile
    ? { x: canvasWidth / 2 - 250 * zoom / 2 - 785 * zoom, y: treeTopInset - 100 * zoom, zoom }
    : { x: (canvasWidth - 1860 * zoom) / 2 - 100 * zoom, y: Math.max(16, treeTopInset - 100 * zoom), zoom }

  useEffect(() => {
    setGraphNodes((current) => {
      const updated = createNodes(records, selectedId, runningActions, events, operations, onRestart, onSelect)
      const dataById = new Map(updated.map((node) => [node.id, node.data]))
      return current.map((node) => {
        const data = dataById.get(node.id)
        return data ? { ...node, selected: node.type === 'host' && node.id === selectedId, data } as WorkbenchGraphNode : node
      })
    })
    setEdges(createEdges(records, selectedId, events))
  }, [records, selectedId, runningActions, events, operations, onRestart, onSelect, setEdges, setGraphNodes])

  return (
    <div className="workbench-canvas-wrap" data-edge-filter={activeEdgeStatus ?? undefined} onKeyDown={(event) => {
      if ((event.key !== 'Enter' && event.key !== ' ') || event.repeat) return
      const target = event.target
      if (!(target instanceof HTMLElement)) return
      const hostElement = target.closest<HTMLElement>('.react-flow__node')
      const detailNode = records[2]
      if (!detailNode || hostElement?.dataset.id !== detailNode.id) return
      event.preventDefault()
      onSelect(detailNode.id)
      onOpenNode(detailNode, hostElement)
    }}>
      <ReactFlow
        className="workbench-canvas"
        nodes={graphNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onSelectionChange={handleSelectionChange}
        onNodeClick={(event, node) => {
          if (node.type !== 'host') return
          onSelect(node.id)
          if (node.id === records[2]?.id) {
            const record = records.find((item) => item.id === node.id)
            if (record) onOpenNode(record, event.currentTarget as HTMLElement)
          }
        }}
        defaultViewport={initialViewport}
        minZoom={0.35}
        maxZoom={1.4}
        nodesConnectable={false}
        edgesReconnectable={false}
        deleteKeyCode={null}
        panOnDrag
        zoomOnScroll
        zoomOnPinch
        ariaLabelConfig={{
          'node.a11yDescription.default': '按回车或空格选中节点。杭州节点也可按回车或空格打开详情；选择电脑节点后，电脑详情节点会显示对应的运行数据和服务操作。',
          'node.a11yDescription.ariaLiveMessage': ({ direction, x, y }) => `节点已向${direction}移动，新位置 ${x}, ${y}`,
          'edge.a11yDescription.default': '电脑状态和操作信息在工作流节点之间流转。',
          'controls.ariaLabel': '画布控制',
          'controls.zoomIn.ariaLabel': '放大画布',
          'controls.zoomOut.ariaLabel': '缩小画布',
          'controls.fitView.ariaLabel': '适应画布',
          'handle.ariaLabel': '工作流连接端口',
        }}
      >
        <Background variant={BackgroundVariant.Dots} gap={21} size={1.1} color="#37465d" />
        <Panel position="top-right" className="workbench-edge-legend nodrag nopan" aria-label="按连线状态筛选">
          <span className="workbench-edge-legend-title">连线</span>
          <div className="workbench-edge-legend-options">
            <button
              type="button"
              className={`workbench-edge-legend-option all ${activeEdgeStatus === null ? 'active' : ''}`}
              aria-pressed={activeEdgeStatus === null}
              aria-label={`显示全部 ${edges.length} 条连线`}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => { event.stopPropagation(); setActiveEdgeStatus(null) }}
            >
              <i className="workbench-edge-legend-swatch" aria-hidden="true" />
              <span>全部</span>
              <strong>{edges.length}</strong>
            </button>
            {edgeStatusOrder.map((status) => {
              const meta = edgeStatusMeta[status]
              return (
                <button
                  key={status}
                  type="button"
                  className={`workbench-edge-legend-option ${status} ${activeEdgeStatus === status ? 'active' : ''}`}
                  aria-pressed={activeEdgeStatus === status}
                  aria-label={`${meta.hint}，共 ${edgeStatusCounts[status]} 条`}
                  title={meta.hint}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={(event) => { event.stopPropagation(); setActiveEdgeStatus((current) => current === status ? null : status) }}
                >
                  <i className="workbench-edge-legend-swatch" aria-hidden="true" />
                  <span>{meta.label}</span>
                  <strong>{edgeStatusCounts[status]}</strong>
                </button>
              )
            })}
          </div>
        </Panel>
        <Controls position="bottom-left" showInteractive={false} aria-label="画布缩放控制" />
        <div className="workbench-canvas-hint">根节点向下分支 · 拖动节点调整树形 · 滚轮缩放</div>
      </ReactFlow>
    </div>
  )
}
