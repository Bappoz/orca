import React from 'react'
import { useReactFlow, ViewportPortal } from '@xyflow/react'
import { useTranslate } from '@/i18n/use-translate'
import type { CanvasInkPoint } from '../../../../../shared/canvas/canvas-model'
import { normalizeInkGeometry } from '../../../../../shared/canvas/canvas-ink-geometry'
import { isPenEraserEnd, useCanvasDrawGesture } from '../draw/use-canvas-draw-gesture'
import { applyUserOps } from '../undo/apply-user-ops'
import { useCanvasStore, reportCanvasFailure } from '../state/canvas-store'
import { containingFrameId } from '../whiteboard/frame-membership'
import { InkSampleBuffer } from './ink-sample-buffer'
import { simplifyInk } from './ink-simplify'
import { INK_DEFAULT_STROKE_WIDTH, inkOutlinePath } from './ink-stroke-path'
import { InkEraserRing } from './InkEraserRing'
import { useInkEraser } from './use-ink-eraser'
import { InkPreviewChunks } from './ink-preview-chunks'

type Preview = { id: number; points: CanvasInkPoint[]; rev?: number }

const DraftStroke = React.memo(function DraftStroke({ points }: { points: CanvasInkPoint[] }) {
  const path = React.useMemo(() => inkOutlinePath(points, INK_DEFAULT_STROKE_WIDTH), [points])
  return <path d={path} className="fill-foreground" />
})

export function InkDraftLayer({
  root,
  boardId,
  enabled,
  eraser
}: {
  root: React.RefObject<HTMLElement | null>
  boardId: string
  enabled: boolean
  /** The Eraser tool; with Pen active only a stylus eraser end erases. */
  eraser: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const flow = useReactFlow()
  const boardRev = useCanvasStore((state) => state.boardsById[boardId]?.rev ?? 0)
  const buffer = React.useRef<InkSampleBuffer | null>(null)
  const frame = React.useRef<number | null>(null)
  const nextId = React.useRef(0)
  const chunked = React.useRef<InkPreviewChunks | null>(null)
  const [chunks, setChunks] = React.useState<CanvasInkPoint[][]>([])
  const [pending, setPending] = React.useState<Preview[]>([])

  const cancelFrame = (): void => {
    if (frame.current !== null) {
      cancelAnimationFrame(frame.current)
      frame.current = null
    }
  }
  const discard = (): void => {
    cancelFrame()
    buffer.current = null
    chunked.current = null
    setChunks([])
  }
  const preview = (): void => {
    if (frame.current !== null) {
      return
    }
    frame.current = requestAnimationFrame(() => {
      frame.current = null
      if (buffer.current && chunked.current) {
        setChunks(chunked.current.update(buffer.current.points))
      }
    })
  }
  const sample = (event: PointerEvent, force = false): void => {
    buffer.current?.add(
      event,
      flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }),
      force
    )
  }
  const finish = (event: PointerEvent): void => {
    sample(event, true)
    const captured = buffer.current
    discard()
    if (!captured?.points.length) {
      return
    }
    const simplified = simplifyInk(captured.points, flow.getZoom())
    const geometry = normalizeInkGeometry({ points: simplified })
    const board = useCanvasStore.getState().boardsById[boardId]
    if (!board) {
      return
    }
    const frameId =
      containingFrameId(board.items, {
        x: geometry.x + geometry.w / 2,
        y: geometry.y + geometry.h / 2
      }) ?? null
    const id = ++nextId.current
    setPending((current) => [...current, { id, points: simplified }])
    const drop = (): void => setPending((current) => current.filter((entry) => entry.id !== id))
    void applyUserOps(boardId, [{ op: 'create', item: { kind: 'ink', ...geometry, frameId } }])
      .then((receipt) => {
        const created = receipt.upserted.find((item) => item.kind === 'ink')
        if (!created) {
          throw new Error('Canvas ink creation returned no item')
        }
        if ((useCanvasStore.getState().boardsById[boardId]?.rev ?? 0) >= receipt.rev) {
          drop()
        } else {
          setPending((current) =>
            current.map((entry) => (entry.id === id ? { ...entry, rev: receipt.rev } : entry))
          )
        }
      })
      .catch((error: unknown) => {
        drop()
        reportCanvasFailure(error, t('canvas.toast.placeItemFailed', 'Could not place the item.'))
      })
  }
  React.useEffect(() => {
    if (pending.some((entry) => entry.rev !== undefined && boardRev >= entry.rev)) {
      setPending((current) =>
        current.filter((entry) => entry.rev === undefined || boardRev < entry.rev)
      )
    }
  }, [boardRev, pending])
  React.useEffect(
    () => () => {
      if (frame.current !== null) {
        cancelAnimationFrame(frame.current)
      }
    },
    []
  )

  const inkEraser = useInkEraser(boardId)
  const erasing = React.useRef(false)

  // One gesture for both tools, so palm and second-touch rules hold while either end is down.
  useCanvasDrawGesture({
    root,
    enabled,
    // A switch between Pen and Eraser cancels the drag in progress.
    scopeId: `${boardId}:${eraser ? 'eraser' : 'pen'}`,
    onStart: (event) => {
      discard()
      erasing.current = eraser || isPenEraserEnd(event)
      if (erasing.current) {
        inkEraser.start(event)
        return
      }
      buffer.current = new InkSampleBuffer(event.pointerType === 'pen')
      chunked.current = new InkPreviewChunks()
      sample(event)
      preview()
    },
    onMove: (events) => {
      if (erasing.current) {
        inkEraser.move(events)
        return
      }
      events.forEach((event) => sample(event))
      preview()
    },
    onEnd: (event) => (erasing.current ? inkEraser.end(event) : finish(event)),
    onCancel: () => {
      discard()
      inkEraser.cancel()
    }
  })
  return (
    <ViewportPortal>
      <svg
        aria-hidden="true"
        width={1}
        height={1}
        className="pointer-events-none absolute left-0 top-0 overflow-visible"
      >
        {pending.map((entry) => (
          <DraftStroke key={entry.id} points={entry.points} />
        ))}
        {chunks.map((chunk, index) => (
          <DraftStroke key={`draft-${index}`} points={chunk} />
        ))}
      </svg>
      <InkEraserRing />
    </ViewportPortal>
  )
}
