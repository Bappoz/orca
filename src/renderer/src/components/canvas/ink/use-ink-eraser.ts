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

type LimitReason = 'ops' | 'board' | 'bytes'

type Drag = {
  last: XYPosition
  edits: Map<string, StrokeEdit>
  staleIds: Set<string>
  capped: boolean
  notified: Set<LimitReason>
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
    const limitMessage = (reason: LimitReason): string => {
      switch (reason) {
        case 'ops':
          return t(
            'canvas.eraser.limit',
            'This drag reached the erase limit. Release and drag again.'
          )
        case 'board':
          return t(
            'canvas.eraser.boardLimit',
            'This board is full. Erase whole strokes or tips instead of splitting.'
          )
        case 'bytes':
          return t(
            'canvas.eraser.undoLimit',
            'This drag reached the undo size limit. Release and drag again.'
          )
      }
    }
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
      const pending = new Map<string, StrokeEdit>()
      for (const event of events) {
        const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
        for (const item of items) {
          if (item.kind !== 'ink' || item.locked === true || current.staleIds.has(item.id)) {
            continue
          }
          const existing = current.edits.get(item.id)
          if (!existing && (current.capped || previews[item.id] !== undefined)) {
            continue
          }
          const reach = inkEraseReach(item, zoom)
          if (!bboxOverlapsSegment(item.x, item.y, item.w, item.h, current.last, point, reach)) {
            continue
          }
          const source = pending.get(item.id)?.fragments ??
            existing?.fragments ?? [inkStrokeAbsolutePoints(item)]
          if (source.length === 0) {
            continue
          }
          const cut = cutInkFragments(source, current.last, point, reach)
          if (cut.changed) {
            pending.set(item.id, { stroke: item, fragments: cut.fragments })
          }
        }
        current.last = point
      }
      const previewUpdates: Record<string, InkErasePreviewFragments> = {}
      for (const [id, edit] of pending) {
        if (!current.edits.has(id) && current.capped) {
          continue
        }
        const drafts = inkFragmentsToDrafts(edit.stroke, edit.fragments)
        const status = current.undoBudget.admit(edit.stroke, drafts)
        if (status === 'ok') {
          current.edits.set(id, edit)
          previewUpdates[id] = inkDraftsToLocalPreview(drafts, edit.stroke.x, edit.stroke.y)
        } else {
          if (status === 'ops' || status === 'bytes') {
            current.capped = true
          }
          if (!current.notified.has(status)) {
            current.notified.add(status)
            toast.info(limitMessage(status))
          }
        }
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
          capped: false,
          notified: new Set(),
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
          toast.info(limitMessage(ops.length > CANVAS_MAX_OPS_PER_APPLY ? 'ops' : 'bytes'))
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
