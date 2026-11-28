import React from 'react'
import { useReactFlow, ViewportPortal } from '@xyflow/react'
import { useTranslate } from '@/i18n/use-translate'
import type { CanvasAnchor } from '../../../../../shared/canvas/canvas-model'
import { useCanvasDrawGesture } from '../draw/use-canvas-draw-gesture'
import { applyUserOps } from '../undo/apply-user-ops'
import { reportCanvasFailure, useCanvasStore } from '../state/canvas-store'
import { arrowCreateOp, arrowTarget } from './arrow-gesture-ops'
import { arrowEndpointNodes } from './arrow-nodes'
import { resolveArrow, type ArrowBox, type ArrowPoint, type ResolvedArrow } from './arrow-geometry'

export type ArrowPreviewData = { line: ResolvedArrow | null; target: ArrowBox | undefined }

export function ArrowPreview({ line, target }: ArrowPreviewData): React.JSX.Element {
  return (
    <ViewportPortal>
      <svg
        aria-hidden="true"
        width={1}
        height={1}
        className="pointer-events-none absolute left-0 top-0 overflow-visible"
        fill="none"
      >
        {line ? (
          <path
            d={`M ${line.from.x} ${line.from.y} L ${line.to.x} ${line.to.y}`}
            stroke="var(--foreground)"
            strokeWidth={2}
          />
        ) : null}
        {target ? (
          <rect
            x={target.x}
            y={target.y}
            width={target.w}
            height={target.h}
            stroke="var(--ring)"
            strokeWidth={2}
          />
        ) : null}
      </svg>
    </ViewportPortal>
  )
}

export function ArrowDraftLayer({
  root,
  boardId,
  enabled
}: {
  root: React.RefObject<HTMLElement | null>
  boardId: string
  enabled: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const flow = useReactFlow()
  const capture = React.useRef<{ from: CanvasAnchor; start: ArrowPoint; zoom: number } | null>(null)
  const frame = React.useRef<number | null>(null)
  const next = React.useRef<ArrowPreviewData | null>(null)
  const [preview, setPreview] = React.useState<ArrowPreviewData | null>(null)
  const point = (event: PointerEvent): ArrowPoint =>
    flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
  const discard = (): void => {
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current)
      frame.current = null
    }
    capture.current = null
    next.current = null
    setPreview(null)
  }
  const move = (event: PointerEvent): void => {
    const started = capture.current
    const items = useCanvasStore.getState().boardsById[boardId]?.items
    if (!started || !items) {
      return
    }
    const live = flow.getNodes()
    const to = arrowTarget(items, point(event), flow.getZoom(), live)
    const endpoints = arrowEndpointNodes(items, live)
    const boxes = new Map([...endpoints].map(([id, entry]) => [id, entry.box]))
    next.current = {
      line: resolveArrow(started.from, to, boxes),
      target: 'itemId' in to ? boxes.get(to.itemId) : undefined
    }
    if (frame.current === null) {
      frame.current = requestAnimationFrame(() => {
        frame.current = null
        setPreview(next.current)
      })
    }
  }
  useCanvasDrawGesture({
    root,
    enabled,
    scopeId: boardId,
    onStart: (event) => {
      discard()
      const items = useCanvasStore.getState().boardsById[boardId]?.items
      if (items) {
        const start = point(event)
        capture.current = {
          start,
          zoom: flow.getZoom(),
          from: arrowTarget(items, start, flow.getZoom(), flow.getNodes())
        }
        move(event)
      }
    },
    onMove: (events) => {
      const event = events.at(-1)
      if (event) {
        move(event)
      }
    },
    onEnd: (event) => {
      const started = capture.current
      const items = useCanvasStore.getState().boardsById[boardId]?.items
      discard()
      if (!started || !items) {
        return
      }
      const end = point(event)
      const to = arrowTarget(items, end, flow.getZoom(), flow.getNodes())
      const op = arrowCreateOp(started.from, to, started.start, end, started.zoom)
      if (!op) {
        return
      }
      void applyUserOps(boardId, [op])
        .then((receipt) => {
          const created = receipt.upserted.find((item) => item.kind === 'arrow')
          if (!created) {
            throw new Error('Canvas arrow creation returned no item')
          }
          if (useCanvasStore.getState().activeBoardId === boardId) {
            useCanvasStore.setState((state) => ({
              pendingSelectId: created.id,
              activeTool: state.activeTool === 'arrow' ? 'select' : state.activeTool
            }))
          }
        })
        .catch((error: unknown) =>
          reportCanvasFailure(error, t('canvas.toast.placeItemFailed', 'Could not place the item.'))
        )
    },
    onCancel: discard
  })
  return preview ? <ArrowPreview {...preview} /> : null
}
