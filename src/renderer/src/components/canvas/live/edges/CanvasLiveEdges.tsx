import React from 'react'
import {
  BaseEdge,
  getBezierPath,
  getSmoothStepPath,
  getStraightPath,
  type EdgeProps,
  type EdgeTypes
} from '@xyflow/react'
import { useTranslate } from '@/i18n/use-translate'
import type { RunGraphMessageType } from '../../../../../../shared/orchestration/orchestration-run-graph'
import { useCanvasStore } from '../../state/canvas-store'
import type { CanvasViewOptions } from '../../state/canvas-view-options'
import type { LiveEdge } from '../live-node-types'

type Variant = 'dependency' | 'dispatch' | 'assign' | 'message'

const STROKE: Record<Variant, React.CSSProperties> = {
  dependency: { stroke: 'var(--border)', strokeWidth: 1.5 },
  dispatch: { stroke: 'var(--muted-foreground)', strokeWidth: 1.5 },
  assign: { stroke: 'var(--border)', strokeWidth: 1, strokeDasharray: '4 4' },
  message: { stroke: 'transparent', strokeWidth: 1 }
}

function usePulseLabel(): (type: RunGraphMessageType) => string {
  const t = useTranslate()
  return (type) => {
    switch (type) {
      case 'dispatch':
        return t('canvas.live.pulse.dispatch', 'Dispatch')
      case 'worker_done':
        return t('canvas.live.pulse.workerDone', 'Done')
      case 'question':
        return t('canvas.live.pulse.question', 'Question')
      case 'escalation':
        return t('canvas.live.pulse.escalation', 'Escalation')
      case 'handoff':
        return t('canvas.live.pulse.handoff', 'Handoff')
      // Not pulsed (PULSE_MESSAGE_TYPES); listed so a new message type fails the type check here.
      case 'status':
      case 'merge_ready':
      case 'decision_gate':
      case 'heartbeat':
        return type
    }
  }
}

type EdgeGeometry = Parameters<typeof getBezierPath>[0]

function edgePath(
  variant: Variant,
  style: CanvasViewOptions['edgeStyle'],
  geometry: EdgeGeometry
): [string, number, number] {
  const shape = style === 'default' ? (variant === 'dispatch' ? 'step' : 'curved') : style
  const [path, labelX, labelY] =
    shape === 'step'
      ? getSmoothStepPath(geometry)
      : shape === 'straight'
        ? getStraightPath(geometry)
        : getBezierPath(geometry)
  return [path, labelX, labelY]
}

function LiveEdgeView({
  variant,
  ...props
}: EdgeProps<LiveEdge> & { variant: Variant }): React.JSX.Element {
  const pulseLabel = usePulseLabel()
  const edgeStyle = useCanvasStore((s) => s.viewOptions.edgeStyle)
  const animated = useCanvasStore((s) => s.viewOptions.messageAnimations)
  const geometry = {
    sourceX: props.sourceX,
    sourceY: props.sourceY,
    sourcePosition: props.sourcePosition,
    targetX: props.targetX,
    targetY: props.targetY,
    targetPosition: props.targetPosition
  }
  const [path, labelX, labelY] = edgePath(variant, edgeStyle, geometry)
  const pulse = animated ? (props.data?.pulse ?? null) : null
  return (
    <>
      <BaseEdge id={props.id} path={path} style={STROKE[variant]} />
      {pulse ? (
        // Keyed by message so each new pulse restarts the animation; hidden under reduced motion.
        <g key={pulse.id} data-canvas-pulse="">
          <path d={path} fill="none" />
          <text x={labelX} y={labelY - 6} textAnchor="middle">
            {pulseLabel(pulse.label)}
          </text>
        </g>
      ) : null}
    </>
  )
}

const DependencyEdge = React.memo((props: EdgeProps<LiveEdge>) => (
  <LiveEdgeView variant="dependency" {...props} />
))
const DispatchEdge = React.memo((props: EdgeProps<LiveEdge>) => (
  <LiveEdgeView variant="dispatch" {...props} />
))
const AssignEdge = React.memo((props: EdgeProps<LiveEdge>) => (
  <LiveEdgeView variant="assign" {...props} />
))
const MessageEdge = React.memo((props: EdgeProps<LiveEdge>) => (
  <LiveEdgeView variant="message" {...props} />
))

export const LIVE_EDGE_TYPES = {
  canvasDependency: DependencyEdge,
  canvasDispatch: DispatchEdge,
  canvasAssign: AssignEdge,
  canvasMessage: MessageEdge
} satisfies EdgeTypes
