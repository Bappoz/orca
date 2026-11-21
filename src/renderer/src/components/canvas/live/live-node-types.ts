import type { Edge, Node } from '@xyflow/react'
import type { CanvasTarget } from '../../../../../shared/canvas/canvas-model'
import type {
  RunGraph,
  RunGraphMessageType,
  RunGraphTaskStatus
} from '../../../../../shared/orchestration/orchestration-run-graph'
import type { RunSummary } from './run-summary'

export type LiveRunStatus = 'loading' | 'live' | 'reconnecting' | 'unsupported' | 'missing'

export type MessagePulse = {
  id: string
  fromPaneKey: string
  toPaneKey: string
  type: RunGraphMessageType
  at: number
}

/** One bound Run as the live store holds it; `graph` is the last snapshot, kept while reconnecting. */
export type LiveRunState = { status: LiveRunStatus; graph: RunGraph | null; pulses: MessagePulse[] }

/** Node data carries ids and graph facts only; agent cards read live status themselves. */
export type RunFrameData = {
  kind: 'run'
  runKey: string
  target: CanvasTarget
  runId: string
  objective: string | null
  status: LiveRunStatus
  summary: RunSummary | null
  collapsed: boolean
}
export type AgentCardData = {
  kind: 'agent'
  /** The host the pane lives on; status rows of this window describe local panes only. */
  target: CanvasTarget
  paneKey: string
  runKey: string | null
  itemId: string | null
  itemRev: number | null
  ended: boolean
  endedAt: number | null
  fallbackTitle: string
  /** The Run frame is placed from this pane item; dragging it moves the item, and the frame follows. */
  anchorsFrame: boolean
}
export type TaskCardData = {
  kind: 'task'
  runKey: string
  taskId: string
  title: string
  status: RunGraphTaskStatus
  assigneePaneKey: string | null
}
export type LiveNodeData = RunFrameData | AgentCardData | TaskCardData
export type LiveEdgeData = { pulse: { id: string; label: RunGraphMessageType } | null }

export type RunFrameNode = Node<RunFrameData, 'canvasRun'>
export type AgentCardNode = Node<AgentCardData, 'canvasAgent'>
export type TaskCardNode = Node<TaskCardData, 'canvasTask'>
export type LiveNode = RunFrameNode | AgentCardNode | TaskCardNode
export type LiveEdgeType = 'canvasDependency' | 'canvasDispatch' | 'canvasAssign' | 'canvasMessage'
export type LiveEdge = Edge<LiveEdgeData, LiveEdgeType>
