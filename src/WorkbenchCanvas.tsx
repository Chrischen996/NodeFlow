import { memo, useCallback, useEffect, useMemo } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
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
    { x: 380, y: 115 },
    { x: 750, y: 115 },
    { x: 380, y: 335 },
    { x: 750, y: 335 },
    { x: 380, y: 555 },
    { x: 750, y: 555 },
  ]
  const selected = records.find((record) => record.id === selectedId) ?? records[0]
  const onlineRecords = records.filter((record) => record.health !== 'offline')

  return [
    {
      id: 'collector',
      type: 'collector',
      position: { x: 30, y: 335 },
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
      position: { x: 1120, y: 105 },
      data: { node: selected, runningActions, onRestart },
      draggable: true,
      selectable: false,
    },
    {
      id: 'recent-alerts',
      type: 'alerts',
      position: { x: 1120, y: 570 },
      data: { events, onSelect },
      draggable: true,
      selectable: false,
    },
    {
      id: 'recent-operations',
      type: 'activity',
      position: { x: 1540, y: 250 },
      data: { operations },
      draggable: true,
      selectable: false,
    },
  ]
}

function createEdges(records: WorkbenchNodeRecord[], selectedId: string, events: WorkbenchEvent[]): Edge[] {
  const reportEdges = records.map((record) => {
    const tone = record.health === 'offline' ? '#df7b81' : record.health === 'warning' ? '#e1aa56' : '#63cba4'
    return {
      id: `report-${record.id}`,
      source: record.id,
      target: 'collector',
      sourceHandle: 'report',
      targetHandle: 'receive',
      type: 'smoothstep',
      label: record.health === 'offline' ? '心跳中断' : record.health === 'warning' ? '状态需关注' : '状态上报',
      markerEnd: { type: MarkerType.ArrowClosed, color: tone },
      style: { stroke: tone },
      labelBgStyle: { fill: '#192638', fillOpacity: 0.96 },
      labelStyle: { fill: '#c4cee0' },
    }
  })
  const alertSources = [...new Set(events.map((event) => event.nodeId))]
  const alertEdges = alertSources.map((nodeId) => ({
    id: `alert-${nodeId}`,
    source: nodeId,
    target: 'recent-alerts',
    sourceHandle: 'inspect',
    targetHandle: 'events-in',
    type: 'smoothstep' as const,
    label: '异常事件',
    markerEnd: { type: MarkerType.ArrowClosed, color: '#e1aa56' },
    style: { stroke: '#a47c43', strokeDasharray: '5 5' },
    labelBgStyle: { fill: '#192638', fillOpacity: 0.96 },
    labelStyle: { fill: '#dbbb86' },
  }))

  return [
    ...reportEdges,
    {
      id: 'selected-host-detail',
      source: selectedId,
      target: 'selected-detail',
      sourceHandle: 'inspect',
      targetHandle: 'detail-in',
      type: 'smoothstep',
      label: '查看主机与服务',
      markerEnd: { type: MarkerType.ArrowClosed, color: '#8199ed' },
      style: { stroke: '#7189ce' },
      labelBgStyle: { fill: '#192638', fillOpacity: 0.96 },
      labelStyle: { fill: '#c4cee0' },
    },
    {
      id: 'detail-operations',
      source: 'selected-detail',
      target: 'recent-operations',
      sourceHandle: 'activity-out',
      targetHandle: 'activity-in',
      type: 'smoothstep',
      label: '重启操作记录',
      markerEnd: { type: MarkerType.ArrowClosed, color: '#8199ed' },
      style: { stroke: '#7189ce' },
      labelBgStyle: { fill: '#192638', fillOpacity: 0.96 },
      labelStyle: { fill: '#c4cee0' },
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
      <Handle type="source" id="report" position={Position.Left} isConnectable={false} className="workbench-node-port source" />
      <Handle type="source" id="inspect" position={Position.Right} isConnectable={false} className="workbench-node-port inspect" />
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
      <Handle type="target" id="receive" position={Position.Right} isConnectable={false} className="workbench-node-port target" />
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
      <Handle type="target" id="detail-in" position={Position.Left} isConnectable={false} className="workbench-node-port target" />
      <Handle type="source" id="activity-out" position={Position.Right} isConnectable={false} className="workbench-node-port source" />
      <NodeDetailsCard node={data.node} runningActions={data.runningActions} onRestart={data.onRestart} />
    </>
  )
}

function AlertsNodeView({ data }: NodeProps<AlertNode>) {
  return (
    <div className="workbench-activity-node workbench-alerts-node" role="group" aria-label="最近异常事件">
      <Handle type="target" id="events-in" position={Position.Left} isConnectable={false} className="workbench-node-port target" />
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
  const [edges, setEdges, onEdgesChange] = useEdgesState(createEdges(records, selectedId, events))
  // SelectionListener reruns its effect when this callback changes.
  const handleSelectionChange = useCallback<OnSelectionChangeFunc<WorkbenchGraphNode>>(({ nodes: selectedNodes }) => {
    const selectedHost = selectedNodes.find((node) => node.type === 'host')
    if (selectedHost) onSelect(selectedHost.id)
  }, [onSelect])
  const viewportWidth = typeof window === 'undefined' ? 1400 : window.innerWidth
  const isMobile = viewportWidth <= 760
  const canvasWidth = viewportWidth <= 760 ? viewportWidth : viewportWidth - 256
  const zoom = isMobile ? 0.92 : Math.max(0.35, Math.min(0.72, (canvasWidth - 48) / 1810))
  const initialViewport = isMobile
    ? { x: canvasWidth / 2 - 316 * zoom / 2 - 1120 * zoom, y: 88 - 105 * zoom, zoom }
    : { x: (canvasWidth - 1810 * zoom) / 2 - 30 * zoom, y: 16, zoom }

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
    <div className="workbench-canvas-wrap" onKeyDown={(event) => {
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
        <Controls position="bottom-left" showInteractive={false} aria-label="画布缩放控制" />
        <div className="workbench-canvas-hint">拖动空白区域平移 · 拖动节点整理工作流 · 滚轮缩放</div>
      </ReactFlow>
    </div>
  )
}
