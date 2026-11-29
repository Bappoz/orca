import React from 'react'
import type { NodeProps } from '@xyflow/react'
import { explicitColor } from './explicit-color'
import { NodeResizeHandles } from './NodeResizeHandles'
import type { FrameNode as FrameNodeType } from './whiteboard-node-types'

export const FrameNode = React.memo(function FrameNode({
  id,
  data,
  selected
}: NodeProps<FrameNodeType>): React.JSX.Element {
  const fillColor = explicitColor(data.color)
  const strokeColor = explicitColor(data.stroke)
  return (
    <div
      data-canvas-item=""
      className={`${fillColor ? `canvas-item-${fillColor}` : '[--canvas-item-fill:var(--canvas-note-default)]'} ${strokeColor ? `canvas-stroke-${strokeColor}` : ''} relative h-full w-full`}
    >
      <div className="size-full overflow-hidden rounded-lg border border-[var(--canvas-item-frame-border,var(--canvas-frame-border))] bg-[var(--canvas-item-frame-tint)]">
        {data.title ? (
          <div
            data-canvas-frame-title
            className="truncate px-3 py-1.5 text-xs font-medium text-[var(--canvas-item-ink)]"
          >
            {data.title}
          </div>
        ) : null}
      </div>
      <NodeResizeHandles nodeId={id} rev={data.rev} selected={selected && !data.locked} />
    </div>
  )
})
