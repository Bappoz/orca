import { useMemo, useRef } from 'react'
import { useReactFlow, type XYPosition } from '@xyflow/react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import {
  CANVAS_MAX_OPS_PER_APPLY,
  type CanvasInkPoint
} from '../../../../../shared/canvas/canvas-model'
import { reportCanvasFailure, useCanvasStore } from '../state/canvas-store'
import { applyUserOps } from '../undo/apply-user-ops'
import { deleteUndoFits, InkEraseUndoBudget } from '../undo/canvas-delete-undo-budget'
import { bboxOverlapsSegment, inkEraseReach } from './ink-erase-hit-test'
import { cutInkFragments, inkStrokeAbsolutePoints, type InkItem } from './ink-partial-erase'
import {
  buildPartialEraseOps,
  inkDraftsToLocalPreview,
  inkFragmentsToDrafts
} from './ink-partial-erase-ops'
import {
  clearInkErasePreviews,
  setInkErasePreviews,
  useInkErasePreview,
  type InkErasePreviewFragments
} from './ink-erase-preview-store'

type StrokeEdit = {
  stroke: InkItem
  fragments: CanvasInkPoint[][]
}

type Drag = {
  last: XYPosition
  edits: Map<string, StrokeEdit>
  staleIds: Set<string>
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

/** Partial-stroke eraser driven by the canvas draw gesture: previews cuts live, commits on release. */
export function useInkEraser(boardId: string): InkEraser {
  const t = useTranslate()
  const flow = useReactFlow()
  const drag = useRef<Drag | null>(null)
  return useMemo(() => {
    const sweep = (current: Drag, events: readonly PointerEvent[]): void => {
      const zoom = flow.getZoom()
      const items = boardItems(boardId)
      const byId = new Map(items.map((item) => [item.id, item]))
      const goneStale: string[] = []
      for (const [id, edit] of current.edits) {
        const live = byId.get(id)
        if (!live || live.kind !== 'ink' || live.locked === true || live.rev !== edit.stroke.rev) {
          current.edits.delete(id)
          current.staleIds.add(id)
          current.undoBudget.remove(id)
          goneStale.push(id)
        }
      }
      if (goneStale.length > 0) {
        clearInkErasePreviews(goneStale)
      }
      const { previews } = useInkErasePreview.getState()
      const previewUpdates: Record<string, InkErasePreviewFragments> = {}
      for (const event of events) {
        const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
        for (const item of items) {
          if (
            item.kind !== 'ink' ||
            current.full ||
            item.locked === true ||
            current.staleIds.has(item.id)
          ) {
            continue
          }
          const existing = current.edits.get(item.id)
          // Skip strokes from an earlier erase batch still in flight.
          if (!existing && previews[item.id] !== undefined) {
            continue
          }
          const reach = inkEraseReach(item, zoom)
          if (!bboxOverlapsSegment(item.x, item.y, item.w, item.h, current.last, point, reach)) {
            continue
          }
          const source = existing ? existing.fragments : [inkStrokeAbsolutePoints(item)]
          if (source.length === 0) {
            continue
          }
          const cut = cutInkFragments(source, current.last, point, reach)
          if (!cut.changed) {
            continue
          }
          const drafts = inkFragmentsToDrafts(item, cut.fragments)
          const status = current.undoBudget.admit(item, drafts)
          if (status === 'ok') {
            current.edits.set(item.id, { stroke: item, fragments: cut.fragments })
            previewUpdates[item.id] = inkDraftsToLocalPreview(drafts, item.x, item.y)
          } else if (!current.full) {
            current.full = true
            toast.info(
              status === 'ops'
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
      setInkErasePreviews(previewUpdates)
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
        clearInkErasePreviews([...current.edits.keys()])
      }
    }
    return {
      start: (event) => {
        cancel()
        const items = boardItems(boardId)
        const present = new Set(items.map((item) => item.id))
        clearInkErasePreviews(
          Object.keys(useInkErasePreview.getState().previews).filter((id) => !present.has(id))
        )
        const boardInkPoints = items.reduce(
          (sum, item) => sum + (item.kind === 'ink' ? item.points.length : 0),
          0
        )
        const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
        drag.current = {
          last: point,
          edits: new Map(),
          staleIds: new Set(),
          full: false,
          undoBudget: new InkEraseUndoBudget(boardId, items.length, boardInkPoints)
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
        const ops = buildPartialEraseOps(items, [...current.edits.values()], flow.getNodes())
        const sent = new Set(ops.flatMap((op) => (op.op === 'delete' ? [op.id] : [])))
        const hits = [...current.edits.keys()]
        clearInkErasePreviews(hits.filter((id) => !sent.has(id)))
        if (ops.length === 0) {
          return
        }
        const board = useCanvasStore.getState().boardsById[boardId]
        if (!board || ops.length > CANVAS_MAX_OPS_PER_APPLY || !deleteUndoFits(board, ops)) {
          clearInkErasePreviews(hits)
          toast.info(
            t(
              'canvas.undo.requestLimit',
              'This selection is too large to undo in one step. Select fewer items and try again.'
            )
          )
          return
        }
        const committed = [...sent]
        void applyUserOps(boardId, ops)
          .then((receipt) => {
            if ((useCanvasStore.getState().boardsById[boardId]?.rev ?? 0) >= receipt.rev) {
              clearInkErasePreviews(committed)
            }
          })
          .catch((error: unknown) => {
            clearInkErasePreviews(committed)
            reportCanvasFailure(error, t('canvas.whiteboard.deleteFailed', 'Could not delete'))
          })
      },
      cancel
    }
  }, [boardId, flow, t])
}
