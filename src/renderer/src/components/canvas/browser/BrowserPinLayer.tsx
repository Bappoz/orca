import { useState, type PointerEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import {
  CANVAS_MAX_TEXT_CHARS,
  type CanvasBrowserItem,
  type CanvasBrowserSnapshot,
  type CanvasCommentItem,
  type CanvasPageRef
} from '../../../../../shared/canvas/canvas-model'
import { useKeepEventsFromFlow } from '../live/nodes/keep-events-from-flow'
import { AskedBotPinFace } from '../comments/AskedBotPinFace'
import { CommentThreadPopover } from '../comments/CommentThreadPopover'
import { reportCanvasFailure } from '../state/canvas-store'
import { addBrowserPin } from './canvas-browser-writes'

type Pin = CanvasCommentItem & { pageRef: CanvasPageRef }
type IndexedPin = { pin: Pin; index: number }
type Point = { x: number; y: number }
type FractionRect = { x: number; y: number; w: number; h: number }

export function BrowserPinMarker({
  boardId,
  pin,
  index,
  position
}: IndexedPin & {
  boardId: string
  position?: Point
}) {
  const t = useTranslate()
  const [root, setRoot] = useState<HTMLDivElement | null>(null)
  useKeepEventsFromFlow(root)
  return (
    <div
      ref={setRoot}
      data-canvas-node-controls
      className={position ? 'absolute -translate-x-1/2 -translate-y-1/2' : 'inline-flex'}
      style={position ? { left: `${position.x * 100}%`, top: `${position.y * 100}%` } : undefined}
    >
      <CommentThreadPopover boardId={boardId} itemId={pin.id}>
        <button
          type="button"
          className={cn(
            'flex size-8 items-center justify-center rounded-full border border-border text-sm font-medium shadow-xs hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring',
            pin.resolved
              ? 'bg-secondary text-secondary-foreground'
              : 'bg-popover text-popover-foreground'
          )}
          aria-label={t('canvas.browser.pinNumber', 'Open pin {{number}}', { number: index + 1 })}
          title={pin.thread[0]?.body}
        >
          {pin.askedBot ? <AskedBotPinFace asked={pin.askedBot} /> : index + 1}
        </button>
      </CommentThreadPopover>
    </div>
  )
}

function fraction(event: PointerEvent<HTMLElement>): Point {
  const box = event.currentTarget.getBoundingClientRect()
  const clamp = (value: number): number => Math.min(1, Math.max(0, value))
  return {
    x: clamp((event.clientX - box.left) / box.width),
    y: clamp((event.clientY - box.top) / box.height)
  }
}

function rectangle(start: Point, end: Point): FractionRect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    w: Math.abs(start.x - end.x),
    h: Math.abs(start.y - end.y)
  }
}

export function BrowserPinDrawing({
  onSelect,
  onCancel
}: {
  onSelect: (rect: FractionRect) => void
  onCancel: () => void
}) {
  const t = useTranslate()
  const [root, setRoot] = useState<HTMLButtonElement | null>(null)
  const [drag, setDrag] = useState<{ start: Point; rect: FractionRect }>()
  useKeepEventsFromFlow(root)
  return (
    <button
      ref={setRoot}
      type="button"
      data-canvas-node-controls
      aria-label={t(
        'canvas.browser.selectPinRectangle',
        'Drag to mark an area, or press Enter to mark the center'
      )}
      className="absolute inset-0 cursor-crosshair touch-none"
      autoFocus
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          onCancel()
        }
      }}
      onPointerDownCapture={(event) => {
        if (event.button !== 0) {
          return
        }
        event.currentTarget.setPointerCapture(event.pointerId)
        const start = fraction(event)
        setDrag({ start, rect: rectangle(start, start) })
      }}
      onPointerMove={(event) => {
        if (drag) {
          setDrag({ ...drag, rect: rectangle(drag.start, fraction(event)) })
        }
      }}
      onPointerUp={(event) => {
        if (!drag) {
          return
        }
        const rect = rectangle(drag.start, fraction(event))
        setDrag(undefined)
        if (rect.w > 0.005 && rect.h > 0.005) {
          onSelect(rect)
        }
      }}
      onPointerCancel={() => setDrag(undefined)}
      onClick={(event) => {
        if (event.detail === 0) {
          onSelect({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 })
        }
      }}
    >
      {drag ? (
        <span
          className="pointer-events-none absolute border-2 border-ring bg-accent/30"
          style={{
            left: `${drag.rect.x * 100}%`,
            top: `${drag.rect.y * 100}%`,
            width: `${drag.rect.w * 100}%`,
            height: `${drag.rect.h * 100}%`
          }}
        />
      ) : null}
    </button>
  )
}

export function BrowserPinComposer({
  boardId,
  browser,
  snapshot,
  selection,
  onClose
}: {
  boardId: string
  browser: CanvasBrowserItem
  snapshot: CanvasBrowserSnapshot
  selection: FractionRect
  onClose: () => void
}) {
  const t = useTranslate()
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)
  const [root, setRoot] = useState<HTMLFormElement | null>(null)
  useKeepEventsFromFlow(root)
  return (
    <form
      ref={setRoot}
      data-canvas-node-controls
      className="grid gap-2 border-t border-border p-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (saving || !body.trim()) {
          return
        }
        const rect = {
          x: selection.x * snapshot.width,
          y: selection.y * snapshot.height,
          w: selection.w * snapshot.width,
          h: selection.h * snapshot.height
        }
        setSaving(true)
        void addBrowserPin(
          boardId,
          browser,
          {
            itemId: browser.id,
            rect,
            selector: '',
            sourceFile: null,
            intent: 'fix',
            priority: 'suggestion',
            rectPage: {
              x: rect.x / snapshot.dpr + snapshot.scrollX,
              y: rect.y / snapshot.dpr + snapshot.scrollY,
              width: rect.w / snapshot.dpr,
              height: rect.h / snapshot.dpr
            }
          },
          body.trim()
        ).then(onClose, (error: unknown) => {
          reportCanvasFailure(error, t('canvas.browser.pinFailed', 'Could not add the pin.'))
          setSaving(false)
        })
      }}
    >
      <Textarea
        value={body}
        onChange={(event) => setBody(event.target.value)}
        autoFocus
        maxLength={CANVAS_MAX_TEXT_CHARS}
        className="min-h-10 resize-none"
        aria-label={t('canvas.browser.pinFeedback', 'Pin feedback')}
        placeholder={t('canvas.browser.pinFeedback', 'Pin feedback')}
      />
      <div className="flex justify-end gap-1">
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {t('canvas.browser.cancelPin', 'Cancel')}
        </Button>
        <Button type="submit" size="sm" disabled={saving || !body.trim()}>
          {t('canvas.browser.savePin', 'Add pin')}
        </Button>
      </div>
    </form>
  )
}
