import React from 'react'
import { useViewportStore, type NodeProps } from '@xyflow/react'
import { explicitColor } from '../whiteboard/explicit-color'
import type { InkNode as InkNodeType } from '../whiteboard/whiteboard-node-types'
import {
  INK_DEFAULT_STROKE_WIDTH,
  inkCentreLinePath,
  inkHitWidth,
  inkOutlinePath
} from './ink-stroke-path'
import { useInkErasePreview } from './ink-erase-preview-store'

/** Its own component so a zoom step re-renders the hit line without rebuilding the outline. */
function InkHitLine({ path, strokeWidth }: { path: string; strokeWidth: number }) {
  const width = useViewportStore((state) => inkHitWidth(strokeWidth, state.transform[2]))
  return (
    <path
      d={path}
      fill="none"
      stroke="transparent"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      pointerEvents="stroke"
    />
  )
}

/** The node box takes no events (see whiteboard-nodes), so only the two paths can be hit. */
export const InkNode = React.memo(function InkNode({
  id,
  data,
  selected
}: NodeProps<InkNodeType>): React.JSX.Element {
  const strokeWidth = data.strokeWidth ?? INK_DEFAULT_STROKE_WIDTH
  const outline = React.useMemo(
    () => inkOutlinePath(data.points, strokeWidth),
    [data.points, strokeWidth]
  )
  const centreLine = React.useMemo(() => inkCentreLinePath(data.points), [data.points])
  const color = explicitColor(data.stroke)
  const preview = useInkErasePreview((state) => state.previews[id])
  const previewOutlines = React.useMemo(
    () => (preview ? preview.map((points) => inkOutlinePath(points, strokeWidth)) : null),
    [preview, strokeWidth]
  )
  const showSelection = selected && (!preview || preview.length > 0)
  return (
    <div className={`${color ? `canvas-stroke-${color}` : ''} relative h-full w-full`}>
      <svg className="absolute inset-0 size-full overflow-visible" aria-hidden="true">
        {previewOutlines ? (
          previewOutlines.map((path, index) => (
            <path
              key={index}
              d={path}
              className="fill-[var(--canvas-item-shape-stroke,var(--foreground))]"
              pointerEvents="none"
            />
          ))
        ) : (
          <>
            <path
              d={outline}
              className="fill-[var(--canvas-item-shape-stroke,var(--foreground))]"
              pointerEvents="visiblePainted"
            />
            <InkHitLine path={centreLine} strokeWidth={strokeWidth} />
          </>
        )}
      </svg>
      {showSelection ? (
        <div className="absolute -inset-1 rounded-sm border border-[var(--ring)]" />
      ) : null}
    </div>
  )
})
