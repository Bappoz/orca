import React from 'react'
import { NodeResizer, useReactFlow, type OnResizeEnd, type OnResizeStart } from '@xyflow/react'
import { translate } from '@/i18n/i18n'
import { applyUserOps } from '../undo/apply-user-ops'
import { reportCanvasFailure } from '../state/canvas-store'
import {
  claimGeometry,
  releaseGeometry,
  rollbackGeometry,
  settleGeometry
} from '../live/geometry-rollback'
import { useCanvasBoardId } from '../focus/canvas-board-id'

const MIN_WIDTH = 40
const MIN_HEIGHT = 24

/** Resizing commits once, on release. Inside a frame React Flow reports frame-relative x/y, so the
 *  frame's origin is added back to keep the stored item board-absolute. */
export function NodeResizeHandles({
  nodeId,
  rev,
  selected
}: {
  nodeId: string
  rev: number
  selected: boolean
}): React.JSX.Element {
  const boardId = useCanvasBoardId()
  const flow = useReactFlow()
  const gesture = React.useRef<number | null>(null)
  // React Flow shifts a resized frame's children, so the gesture owns them from the start.
  const onResizeStart = React.useCallback<OnResizeStart>(() => {
    if (boardId === null) {
      return
    }
    if (gesture.current !== null) {
      releaseGeometry(boardId, gesture.current)
    }
    const owned = flow
      .getNodes()
      .filter((node) => node.id === nodeId || node.parentId === nodeId)
      .map((node) => node.id)
    gesture.current = claimGeometry(boardId, owned)
  }, [boardId, flow, nodeId])
  React.useEffect(
    () => () => {
      if (boardId !== null && gesture.current !== null) {
        releaseGeometry(boardId, gesture.current)
      }
    },
    [boardId]
  )
  const onResizeEnd = React.useCallback<OnResizeEnd>(
    (_event, params) => {
      const token = gesture.current
      gesture.current = null
      const internal = flow.getInternalNode(nodeId)
      if (boardId === null || !internal || token === null) {
        if (boardId !== null && token !== null) {
          releaseGeometry(boardId, token)
        }
        return
      }
      const originX = internal.internals.positionAbsolute.x - internal.position.x
      const originY = internal.internals.positionAbsolute.y - internal.position.y
      applyUserOps(boardId, [
        {
          op: 'update',
          id: nodeId,
          expectedRev: rev,
          patch: {
            x: originX + params.x,
            y: originY + params.y,
            w: params.width,
            h: params.height
          }
        }
      ]).then(
        () => settleGeometry(boardId, token),
        (error: unknown) => {
          reportCanvasFailure(
            error,
            translate('canvas.whiteboard.saveFailed', 'Could not save the change')
          )
          rollbackGeometry(boardId, token)
        }
      )
    },
    [boardId, flow, nodeId, rev]
  )
  return (
    <NodeResizer
      isVisible={selected}
      minWidth={MIN_WIDTH}
      minHeight={MIN_HEIGHT}
      onResizeStart={onResizeStart}
      onResizeEnd={onResizeEnd}
    />
  )
}
