import React from 'react'
import type { NodeProps } from '@xyflow/react'
import { explicitColor } from './explicit-color'
import { NodeResizeHandles } from './NodeResizeHandles'
import type { ShapeNode as ShapeNodeType } from './whiteboard-node-types'

export const ShapeNode = React.memo(function ShapeNode({
  id,
  data,
  selected
}: NodeProps<ShapeNodeType>): React.JSX.Element {
  const strokeColor = explicitColor(data.stroke)
  return (
    <div
      className={`canvas-item-${data.color} ${strokeColor ? `canvas-stroke-${strokeColor}` : ''} relative h-full w-full`}
    >
      {data.shape === 'diamond' ? (
        <svg
          className="absolute inset-0 size-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polygon
            points="50,1 99,50 50,99 1,50"
            className="fill-[var(--canvas-item-fill)] stroke-[var(--canvas-item-shape-stroke)]"
            strokeWidth={1.5}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      ) : (
        <div
          className={`absolute inset-0 border-[1.5px] border-[var(--canvas-item-shape-stroke)] bg-[var(--canvas-item-fill)] ${data.shape === 'ellipse' ? 'rounded-[50%]' : 'rounded-md'}`}
        />
      )}
      {data.label ? (
        <div className="absolute inset-0 flex items-center justify-center overflow-hidden p-2 text-center text-sm text-[var(--canvas-item-ink)]">
          {data.label}
        </div>
      ) : null}
      <NodeResizeHandles nodeId={id} rev={data.rev} selected={selected && !data.locked} />
    </div>
  )
})
