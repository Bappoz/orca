import React from 'react'
import { useReactFlow, useViewportStore } from '@xyflow/react'
import { useTranslate } from '@/i18n/use-translate'
import type { CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { useCanvasBoardId } from '../focus/canvas-board-id'
import { useCanvasDrawGesture } from '../draw/use-canvas-draw-gesture'
import { useKeepEventsFromFlow } from '../live/nodes/keep-events-from-flow'
import { applyUserOps } from '../undo/apply-user-ops'
import { reportCanvasFailure, useCanvasStore } from '../state/canvas-store'
import { arrowEndOp, arrowTarget } from './arrow-gesture-ops'
import { arrowEndpointNodes } from './arrow-nodes'
import { resolveArrow, type ArrowPoint } from './arrow-geometry'
import { ArrowPreview, type ArrowPreviewData } from './ArrowDraftLayer'

type ArrowItem = Extract<CanvasItem, { kind: 'arrow' }>

function EndHandle({
  boardId,
  itemId,
  end,
  point,
  origin
}: {
  boardId: string
  itemId: string
  end: 'from' | 'to'
  point: ArrowPoint
  origin: ArrowPoint
}): React.JSX.Element {
  const t = useTranslate()
  const flow = useReactFlow()
  const tool = useCanvasStore((state) => state.activeTool)
  const zoom = useViewportStore((state) => state.transform[2])
  const [element, setElement] = React.useState<HTMLButtonElement | null>(null)
  useKeepEventsFromFlow(element)
  const root = React.useMemo(
    () => ({ current: element?.closest<HTMLElement>('.react-flow') ?? null }),
    [element]
  )
  const captured = React.useRef<{ item: ArrowItem; start: ArrowPoint } | null>(null)
  const saving = React.useRef(false)
  const frame = React.useRef<number | null>(null)
  const next = React.useRef<ArrowPreviewData | null>(null)
  const [preview, setPreview] = React.useState<ArrowPreviewData | null>(null)
  const current = (): ArrowItem | null => {
    const item = useCanvasStore
      .getState()
      .boardsById[boardId]?.items.find((entry) => entry.id === itemId)
    return item?.kind === 'arrow' && !item.locked ? item : null
  }
  const discard = (): void => {
    captured.current = null
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current)
      frame.current = null
    }
    next.current = null
    setPreview(null)
  }
  const anchorAt = (event: PointerEvent) => {
    const items = useCanvasStore.getState().boardsById[boardId]?.items ?? []
    const live = flow.getNodes()
    const position = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
    return {
      anchor: arrowTarget(items, position, flow.getZoom(), live),
      endpoints: arrowEndpointNodes(items, live)
    }
  }
  const commit = (item: ArrowItem, anchor: Parameters<typeof arrowEndOp>[2]): void => {
    const op = arrowEndOp(item, end, anchor)
    if (op && !saving.current) {
      saving.current = true
      void applyUserOps(boardId, [op]).then(
        () => {
          saving.current = false
        },
        (error: unknown) => {
          saving.current = false
          reportCanvasFailure(error, t('canvas.whiteboard.saveFailed', 'Could not save the change'))
        }
      )
    }
  }
  useCanvasDrawGesture({
    root,
    enabled: tool === 'select',
    scopeId: `${boardId}:${itemId}:${end}`,
    acceptTarget: (target) => target instanceof Element && element?.contains(target) === true,
    onStart: (event) => {
      discard()
      const item = current()
      if (item) {
        captured.current = { item, start: { x: event.clientX, y: event.clientY } }
      }
    },
    onMove: (events) => {
      const item = captured.current?.item
      const event = events.at(-1)
      if (!item || !event) {
        return
      }
      const { anchor, endpoints } = anchorAt(event)
      const boxes = new Map([...endpoints].map(([id, entry]) => [id, entry.box]))
      next.current = {
        line: resolveArrow(
          end === 'from' ? anchor : item.from,
          end === 'to' ? anchor : item.to,
          boxes
        ),
        target: 'itemId' in anchor ? boxes.get(anchor.itemId) : undefined
      }
      if (frame.current === null) {
        frame.current = requestAnimationFrame(() => {
          frame.current = null
          setPreview(next.current)
        })
      }
    },
    onEnd: (event) => {
      const started = captured.current
      discard()
      if (
        started &&
        Math.hypot(event.clientX - started.start.x, event.clientY - started.start.y) >= 2
      ) {
        commit(started.item, anchorAt(event).anchor)
      }
    },
    onCancel: discard
  })
  return (
    <>
      <button
        ref={setElement}
        type="button"
        aria-label={
          end === 'from'
            ? t('canvas.arrow.start', 'Arrow start')
            : t('canvas.arrow.end', 'Arrow end')
        }
        className="absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-ring bg-background outline-none focus-visible:ring-2 focus-visible:ring-ring"
        style={{
          left: point.x - origin.x,
          top: point.y - origin.y,
          width: 12 / zoom,
          height: 12 / zoom,
          pointerEvents: 'auto',
          touchAction: 'none'
        }}
        onKeyDown={(event) => {
          const dx = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
          const dy = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0
          if (dx === 0 && dy === 0) {
            return
          }
          event.preventDefault()
          event.stopPropagation()
          const item = current()
          const step = event.shiftKey ? 10 : 1
          const anchor = item?.[end]
          if (item && anchor && !('itemId' in anchor) && !event.repeat) {
            commit(item, { x: anchor.x + dx * step, y: anchor.y + dy * step })
          }
        }}
      />
      {preview ? <ArrowPreview {...preview} /> : null}
    </>
  )
}

export function ArrowEndHandles({
  itemId,
  from,
  to,
  origin
}: {
  itemId: string
  from: ArrowPoint
  to: ArrowPoint
  origin: ArrowPoint
}): React.JSX.Element | null {
  const boardId = useCanvasBoardId()
  return boardId ? (
    <>
      <EndHandle boardId={boardId} itemId={itemId} end="from" point={from} origin={origin} />
      <EndHandle boardId={boardId} itemId={itemId} end="to" point={to} origin={origin} />
    </>
  ) : null
}
