import { BotNode } from './BotNode'
import type { NodeTypes } from '@xyflow/react'
import { WHITEBOARD_NODE_TYPES } from '../whiteboard/whiteboard-node-types'
import { AgentCardNode } from './nodes/AgentCardNode'
import { RunFrameNode } from './nodes/RunFrameNode'
import { TaskCardNode } from './nodes/TaskCardNode'

// Module constants: React Flow re-creates every node when these objects change identity.
export const LIVE_NODE_TYPES = {
  ...WHITEBOARD_NODE_TYPES,
  canvasBot: BotNode,
  canvasRun: RunFrameNode,
  canvasAgent: AgentCardNode,
  canvasTask: TaskCardNode
} satisfies NodeTypes

export { LIVE_EDGE_TYPES } from './edges/CanvasLiveEdges'
