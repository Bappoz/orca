import { useMemo, useRef } from 'react'
import { useReactFlow, type XYPosition } from '@xyflow/react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { CANVAS_MAX_OPS_PER_APPLY } from '../../../../../shared/canvas/canvas-model'
import { reportCanvasFailure, useCanvasStore } from '../state/canvas-store'
import { applyUserOps } from '../undo/apply-user-ops'
import { deleteUndoFits, InkEraseUndoBudget } from '../undo/canvas-delete-undo-budget'
import { deleteWhiteboardOps } from '../whiteboard/delete-whiteboard-ops'
import { inkStrokeHit } from './ink-erase-hit-test'
import {
  markErasedStrokes,
  unmarkErasedStrokes,
  useInkErasePreview
} from './ink-erase-preview-store'

type Drag = {
  last: XYPosition
  hitRevs: Map<string, number>
  full: boolean
  undoBudget: InkEraseUndoBudget
}

export type InkEraser = {
  start: (event: PointerEvent) => void
  move: (events: readonly PointerEvent[]) => void
  end: (event: PointerEvent) => void
  cancel: () => void
}

const boardItems = (boardId: string) => useCanvasStore.getState().boardsById[boardId]?.items ?? []

/** Whole-stroke eraser driven by the canvas draw gesture: marks while dragging, deletes on release. */
export function useInkEraser(boardId: string): InkEraser {
  const t = useTranslate()
  const flow = useReactFlow()
  const drag = useRef<Drag | null>(null)
  return useMemo(() => {
    const sweep = (current: Drag, events: readonly PointerEvent[]): void => {
      const zoom = flow.getZoom()
      const items = boardItems(boardId)
      const { marked } = useInkErasePreview.getState()
      const found: string[] = []
      for (const event of events) {
        const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
        for (const item of items) {
          // Already marked covers this drag and an earlier delete still in flight.
          if (
            item.kind !== 'ink' ||
            current.full ||
            item.locked === true ||
            current.hitRevs.has(item.id) ||
            marked[item.id] ||
            !inkStrokeHit(item, current.last, point, zoom)
          ) {
            continue
          }
          if (current.hitRevs.size < CANVAS_MAX_OPS_PER_APPLY && current.undoBudget.admit(item)) {
            current.hitRevs.set(item.id, item.rev)
            found.push(item.id)
          } else if (!current.full) {
            current.full = true
            toast.info(
              current.hitRevs.size >= CANVAS_MAX_OPS_PER_APPLY
                ? t(
                    'canvas.eraser.limit',
                    'One drag erases at most {{count}} strokes. Drag again to erase more.',
                    { count: CANVAS_MAX_OPS_PER_APPLY }
                  )
                : t(
                    'canvas.eraser.undoLimit',
                    'This drag reached the undo size limit. Release and drag again.'
                  )
            )
          }
        }
        current.last = point
      }
      if (found.length > 0) {
        markErasedStrokes(found)
      }
      useInkErasePreview.setState({ ring: { ...current.last, zoom } })
    }
    const take = (): Drag | null => {
      const current = drag.current
      drag.current = null
      useInkErasePreview.setState({ ring: null })
      return current
    }
    const cancel = (): void => {
      const current = take()
      if (current) {
        unmarkErasedStrokes([...current.hitRevs.keys()])
      }
    }
    return {
      start: (event) => {
        cancel()
        const present = new Set(boardItems(boardId).map((item) => item.id))
        unmarkErasedStrokes(
          Object.keys(useInkErasePreview.getState().marked).filter((id) => !present.has(id))
        )
        const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
        drag.current = {
          last: point,
          hitRevs: new Map(),
          full: false,
          undoBudget: new InkEraseUndoBudget(boardId)
        }
        sweep(drag.current, [event])
      },
      move: (events) => {
        if (drag.current) {
          sweep(drag.current, events)
        }
      },
      end: (event) => {
        if (!drag.current) {
          return
        }
        sweep(drag.current, [event])
        const current = take()
        if (!current) {
          return
        }
        const items = boardItems(boardId)
        // Topmost first: undo re-creates in reverse, which keeps the strokes' relative order.
        const ops = deleteWhiteboardOps(
          items.toSorted((a, b) => b.z - a.z),
          items.filter((item) => current.hitRevs.get(item.id) === item.rev).map((item) => item.id),
          flow.getNodes()
        )
        const sent = new Set(ops.map((op) => (op.op === 'delete' ? op.id : null)))
        const hits = [...current.hitRevs.keys()]
        unmarkErasedStrokes(hits.filter((id) => !sent.has(id)))
        if (ops.length === 0) {
          return
        }
        const board = useCanvasStore.getState().boardsById[boardId]
        if (!board || ops.length > CANVAS_MAX_OPS_PER_APPLY || !deleteUndoFits(board, ops)) {
          unmarkErasedStrokes(hits)
          toast.info(
            t(
              'canvas.undo.requestLimit',
              'This selection is too large to undo in one step. Select fewer items and try again.'
            )
          )
          return
        }
        void applyUserOps(boardId, ops).catch((error: unknown) => {
          unmarkErasedStrokes(hits)
          reportCanvasFailure(error, t('canvas.whiteboard.deleteFailed', 'Could not delete'))
        })
      },
      cancel
    }
  }, [boardId, flow, t])
}
