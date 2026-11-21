import React from 'react'
import { Handle, Position, type NodeProps } from '@xyflow/react'
import { AgentStateDot, type AgentDotState } from '@/components/agent/status/AgentStateDot'
import { useTranslate } from '@/i18n/use-translate'
import type { RunGraphTaskStatus } from '../../../../../../shared/orchestration/orchestration-run-graph'
import type { TaskCardNode as TaskCardNodeType } from '../live-node-types'

const DOT: Record<RunGraphTaskStatus, AgentDotState> = {
  pending: 'idle',
  ready: 'idle',
  dispatched: 'working',
  blocked: 'blocked',
  completed: 'done',
  failed: 'failed'
}

function useTaskStatusLabel(): (status: RunGraphTaskStatus) => string {
  const t = useTranslate()
  return (status) => {
    switch (status) {
      case 'pending':
        return t('canvas.live.task.pending', 'Pending')
      case 'ready':
        return t('canvas.live.task.ready', 'Ready')
      case 'dispatched':
        return t('canvas.live.task.dispatched', 'In progress')
      case 'blocked':
        return t('canvas.live.task.blocked', 'Blocked')
      case 'completed':
        return t('canvas.live.task.completed', 'Done')
      case 'failed':
        return t('canvas.live.task.failed', 'Failed')
    }
  }
}

export const TaskCardNode = React.memo(function TaskCardNode({
  data
}: NodeProps<TaskCardNodeType>): React.JSX.Element {
  const statusLabel = useTaskStatusLabel()
  return (
    <>
      <Handle type="target" position={Position.Left} isConnectable={false} className="opacity-0" />
      <div className="flex h-full flex-col justify-center gap-1 rounded-md border border-border bg-card px-3 text-xs text-card-foreground shadow-xs">
        <span className="truncate font-medium">{data.title}</span>
        <span className="flex items-center gap-1.5 text-2xs text-muted-foreground">
          <AgentStateDot state={DOT[data.status]} />
          {statusLabel(data.status)}
        </span>
      </div>
      <Handle type="source" position={Position.Right} isConnectable={false} className="opacity-0" />
    </>
  )
})
