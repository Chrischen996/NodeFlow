import { memo, useEffect } from 'react'
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Panel,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react'

type ControlNodeData = Record<string, unknown> & {
  kind: string
  title: string
  subtitle: string
  detail: string
  status: string
  icon: string
  tone: 'ready' | 'pending'
}

type ControlNode = Node<ControlNodeData, 'controlNode'>

const initialNodes: ControlNode[] = [
  { id: 'workbench-request', type: 'controlNode', position: { x: 30, y: 70 }, data: { kind: '控制入口', title: 'NodeFlow 工作台', subtitle: '选择目标电脑 · 确认重启', detail: '当前为前端演示操作', status: '本地演示', icon: '⌂', tone: 'ready' } },
  { id: 'cloud-auth', type: 'controlNode', position: { x: 305, y: 70 }, data: { kind: '云端服务', title: '身份与权限校验', subtitle: '确认用户权限和目标归属', detail: '拒绝未授权或过期指令', status: '待接入', icon: '☁', tone: 'pending' } },
  { id: 'command-queue', type: 'controlNode', position: { x: 580, y: 70 }, data: { kind: '云端服务', title: '指令队列', subtitle: '目标电脑 · 操作类型 · 唯一编号', detail: '设置有效期并防止重复执行', status: '待接入', icon: '⇢', tone: 'pending' } },
  { id: 'collector', type: 'controlNode', position: { x: 855, y: 70 }, data: { kind: '目标电脑', title: 'NodeFlow 采集器', subtitle: '电脑主动连接云端', detail: '验证目标与操作白名单', status: '未安装', icon: '◎', tone: 'pending' } },
  { id: 'executor', type: 'controlNode', position: { x: 1130, y: 70 }, data: { kind: '目标电脑', title: '本机执行器', subtitle: '只执行预设的重启操作', detail: '不接收任意命令文本', status: '待实现', icon: '⚙', tone: 'pending' } },
  { id: 'docker', type: 'controlNode', position: { x: 1130, y: 340 }, data: { kind: '本机服务', title: 'Docker Engine', subtitle: '重启指定容器或 Docker 引擎', detail: '重启引擎会影响本机全部容器', status: '无实时连接', icon: '▦', tone: 'pending' } },
  { id: 'health-check', type: 'controlNode', position: { x: 855, y: 340 }, data: { kind: '执行后检查', title: '健康检查', subtitle: '等待采集器重新连上', detail: '再次确认 Docker 可用', status: '等待执行', icon: '✓', tone: 'pending' } },
  { id: 'agent-result', type: 'controlNode', position: { x: 580, y: 340 }, data: { kind: '结果回传', title: '采集器回报', subtitle: '发送执行状态和检查结果', detail: '断线后由采集器恢复连接', status: '等待执行', icon: '↩', tone: 'pending' } },
  { id: 'audit-log', type: 'controlNode', position: { x: 305, y: 340 }, data: { kind: '云端服务', title: '操作审计记录', subtitle: '操作者 · 目标 · 时间 · 结果', detail: '便于追踪每次远程操作', status: '待接入', icon: '▤', tone: 'pending' } },
  { id: 'workbench-result', type: 'controlNode', position: { x: 30, y: 340 }, data: { kind: '状态展示', title: '工作台结果', subtitle: '成功 · 失败 · 未收到回报', detail: '只有健康检查通过才报成功', status: '等待回报', icon: '◌', tone: 'pending' } },
]

const initialEdges: Edge[] = [
  { id: 'request-auth', source: 'workbench-request', target: 'cloud-auth', sourceHandle: 'out-right', targetHandle: 'in-left', type: 'smoothstep', animated: true, label: '重启申请', markerEnd: { type: MarkerType.ArrowClosed, color: '#8199ed' }, labelBgStyle: { fill: '#1b293b', fillOpacity: 1 }, labelStyle: { fill: '#c4cee0' } },
  { id: 'auth-queue', source: 'cloud-auth', target: 'command-queue', sourceHandle: 'out-right', targetHandle: 'in-left', type: 'smoothstep', animated: true, label: '鉴权通过', markerEnd: { type: MarkerType.ArrowClosed, color: '#8199ed' }, labelBgStyle: { fill: '#1b293b', fillOpacity: 1 }, labelStyle: { fill: '#c4cee0' } },
  { id: 'queue-agent', source: 'command-queue', target: 'collector', sourceHandle: 'out-right', targetHandle: 'in-left', type: 'smoothstep', animated: true, label: '安全通道下发', markerEnd: { type: MarkerType.ArrowClosed, color: '#8199ed' }, labelBgStyle: { fill: '#1b293b', fillOpacity: 1 }, labelStyle: { fill: '#c4cee0' } },
  { id: 'agent-executor', source: 'collector', target: 'executor', sourceHandle: 'out-right', targetHandle: 'in-left', type: 'smoothstep', animated: true, label: '白名单校验', markerEnd: { type: MarkerType.ArrowClosed, color: '#8199ed' }, labelBgStyle: { fill: '#1b293b', fillOpacity: 1 }, labelStyle: { fill: '#c4cee0' } },
  { id: 'executor-docker', source: 'executor', target: 'docker', sourceHandle: 'out-bottom', targetHandle: 'in-top', type: 'smoothstep', animated: true, label: '执行重启', markerEnd: { type: MarkerType.ArrowClosed, color: '#8199ed' }, labelBgStyle: { fill: '#1b293b', fillOpacity: 1 }, labelStyle: { fill: '#c4cee0' } },
  { id: 'docker-health', source: 'docker', target: 'health-check', sourceHandle: 'out-left', targetHandle: 'in-right', type: 'smoothstep', animated: true, label: '服务状态', markerEnd: { type: MarkerType.ArrowClosed, color: '#62cba6' }, labelBgStyle: { fill: '#1b293b', fillOpacity: 1 }, labelStyle: { fill: '#c4cee0' }, style: { stroke: '#62cba6' } },
  { id: 'health-agent', source: 'health-check', target: 'agent-result', sourceHandle: 'out-left', targetHandle: 'in-right', type: 'smoothstep', animated: true, label: '检查结果', markerEnd: { type: MarkerType.ArrowClosed, color: '#62cba6' }, labelBgStyle: { fill: '#1b293b', fillOpacity: 1 }, labelStyle: { fill: '#c4cee0' }, style: { stroke: '#62cba6' } },
  { id: 'agent-audit', source: 'agent-result', target: 'audit-log', sourceHandle: 'out-left', targetHandle: 'in-right', type: 'smoothstep', animated: true, label: '操作结果', markerEnd: { type: MarkerType.ArrowClosed, color: '#62cba6' }, labelBgStyle: { fill: '#1b293b', fillOpacity: 1 }, labelStyle: { fill: '#c4cee0' }, style: { stroke: '#62cba6' } },
  { id: 'audit-workbench', source: 'audit-log', target: 'workbench-result', sourceHandle: 'out-left', targetHandle: 'in-right', type: 'smoothstep', animated: true, label: '更新状态', markerEnd: { type: MarkerType.ArrowClosed, color: '#62cba6' }, labelBgStyle: { fill: '#1b293b', fillOpacity: 1 }, labelStyle: { fill: '#c4cee0' }, style: { stroke: '#62cba6' } },
]

function ControlFlowNodeView({ data }: NodeProps<ControlNode>) {
  return (
    <div className={`control-node ${data.tone}`} role="group" aria-label={`${data.title}，${data.status}。${data.subtitle}。${data.detail}`}>
      <Handle type="target" id="in-left" position={Position.Left} isConnectable={false} className="control-node-port target" />
      <Handle type="source" id="out-right" position={Position.Right} isConnectable={false} className="control-node-port source" />
      <Handle type="target" id="in-right" position={Position.Right} isConnectable={false} className="control-node-port target" />
      <Handle type="source" id="out-left" position={Position.Left} isConnectable={false} className="control-node-port source" />
      <Handle type="target" id="in-top" position={Position.Top} isConnectable={false} className="control-node-port target" />
      <Handle type="source" id="out-bottom" position={Position.Bottom} isConnectable={false} className="control-node-port source" />
      <header className="control-node-header">
        <span className="control-node-icon" aria-hidden="true">{data.icon}</span>
        <div className="control-node-heading"><small>{data.kind}</small><strong className="control-node-title">{data.title}</strong></div>
        <span className={`control-node-status ${data.tone}`}>{data.status}</span>
      </header>
      <div className="control-node-body">
        <span className="control-node-subtitle">{data.subtitle}</span>
        <span className="control-node-detail">{data.detail}</span>
      </div>
    </div>
  )
}

const nodeTypes: NodeTypes = { controlNode: memo(ControlFlowNodeView) }

export default function RemoteControlCanvas({ targetNodeName }: { targetNodeName: string }) {
  const [nodes, setNodes, onNodesChange] = useNodesState<ControlNode>(initialNodes)
  const [edges, , onEdgesChange] = useEdgesState(initialEdges)

  useEffect(() => {
    setNodes((current) => current.map((node) => node.id === 'workbench-request'
      ? { ...node, data: { ...node.data, detail: `目标电脑：${targetNodeName} · 仅演示` } }
      : node))
  }, [setNodes, targetNodeName])

  return (
    <div className="control-canvas-wrap">
      <div className="control-canvas" role="region" aria-label="远程 Docker 控制通道画布">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          fitView
          fitViewOptions={{ padding: 0.16, minZoom: 0.38, maxZoom: 0.82 }}
          minZoom={0.28}
          maxZoom={1.3}
          nodesConnectable={false}
          edgesReconnectable={false}
          deleteKeyCode={null}
          panOnDrag
          zoomOnScroll
          zoomOnPinch
          ariaLabelConfig={{
            'node.a11yDescription.default': '按回车或空格选中节点，再用方向键移动。画布节点只用于展示架构。',
            'node.a11yDescription.keyboardDisabled': '按回车或空格选中节点。',
            'node.a11yDescription.ariaLiveMessage': ({ direction, x, y }) => `节点已向${direction}移动，新位置 ${x}, ${y}`,
            'edge.a11yDescription.default': '架构流程连线。',
            'controls.ariaLabel': '画布控制',
            'controls.zoomIn.ariaLabel': '放大画布',
            'controls.zoomOut.ariaLabel': '缩小画布',
            'controls.fitView.ariaLabel': '适应画布',
            'minimap.ariaLabel': '画布概览',
            'handle.ariaLabel': '流程连接端口',
          }}
        >
          <Background variant={BackgroundVariant.Dots} gap={21} size={1.1} color="#37465d" />
          <MiniMap pannable zoomable nodeColor={(node) => node.data.tone === 'ready' ? '#63c7a1' : '#7787a2'} aria-label="控制流程小地图" />
          <Controls position="bottom-left" showInteractive={false} aria-label="画布缩放控制" />
          <Panel position="top-right" className="control-canvas-note">当前为远程控制方案演示，尚未连接真实电脑。</Panel>
        </ReactFlow>
      </div>
      <ol className="control-canvas-accessible-list" aria-label="远程控制流程步骤">
        <li>工作台确认重启目标。</li>
        <li>云端校验身份与权限并生成指令。</li>
        <li>目标电脑上的 NodeFlow 采集器接收指令并验证白名单。</li>
        <li>本机执行器重启 Docker Engine。</li>
        <li>健康检查通过后，结果经采集器和云端回传工作台并写入审计记录。</li>
      </ol>
    </div>
  )
}
