import { memo, useEffect, useMemo, useState } from 'react'
import type { Node, NodeProps } from '@xyflow/react'
import { Globe, Loader2, Pin, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store'
import { useRuntimeHostDisconnected } from '@/store/slices/runtime-status/views/use-runtime-status-view'
import type { CanvasBrowserItem, CanvasItem } from '../../../../../shared/canvas/canvas-model'
import { canvasBrowserPins } from '../../../../../shared/canvas/canvas-browser-source'
import { redactCanvasBrowserUrl } from '../../../../../shared/canvas/canvas-browser-url-redaction'
import { useCanvasBoardId } from '../focus/canvas-board-id'
import { useFileNodePreview } from '../items/FileNodePreview'
import { useCommentViewStore } from '../comments/comment-view-store'
import { useKeepEventsFromFlow } from '../live/nodes/keep-events-from-flow'
import { useCanvasStore } from '../state/canvas-store'
import { NodeResizeHandles } from '../whiteboard/NodeResizeHandles'
import { BrowserPinComposer, BrowserPinDrawing, BrowserPinMarker } from './BrowserPinLayer'
import { canvasBrowserRpcTarget, linkedCanvasPage } from './canvas-browser-route'

export type CanvasBrowserNode = Node<
  {
    kind: 'browser'
    itemId: string
    rev: number
    locked: boolean
  },
  'canvasBrowser'
>

const NO_ITEMS: readonly CanvasItem[] = []
type Selection = Parameters<Parameters<typeof BrowserPinDrawing>[0]['onSelect']>[0]

export const BrowserNode = memo(function BrowserNode({
  data,
  selected
}: NodeProps<CanvasBrowserNode>) {
  const boardId = useCanvasBoardId()
  const items = useCanvasStore(
    (state) => (boardId ? state.boardsById[boardId]?.items : null) ?? NO_ITEMS
  )
  const item = items.find((entry) => entry.id === data.itemId)
  return boardId && item?.kind === 'browser' ? (
    <BrowserCard
      key={`${item.id}:${item.snapshot?.assetId}:${item.snapshot?.capturedAt}`}
      boardId={boardId}
      item={item}
      items={items}
      selected={selected}
    />
  ) : null
})

function BrowserCard({
  boardId,
  item,
  items,
  selected
}: {
  boardId: string
  item: CanvasBrowserItem
  items: readonly CanvasItem[]
  selected: boolean
}) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const snapshot = item.snapshot
  const page = useAppStore((state) => linkedCanvasPage(state, item.page))
  const targetKind = useAppStore((state) => canvasBrowserRpcTarget(state, item.page)?.kind)
  const environmentId = useAppStore((state) => {
    const target = canvasBrowserRpcTarget(state, item.page)
    return target?.kind === 'environment' ? target.environmentId : null
  })
  const offline = useRuntimeHostDisconnected(environmentId)
  const showResolved = useCommentViewStore((state) => state.showResolved)
  const [retry, setRetry] = useState(0)
  const [retryButton, setRetryButton] = useState<HTMLButtonElement | null>(null)
  const [actions, setActions] = useState<HTMLDivElement | null>(null)
  const [orphanList, setOrphanList] = useState<HTMLDivElement | null>(null)
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [drawing, setDrawing] = useState(false)
  const [selection, setSelection] = useState<Selection>()
  useKeepEventsFromFlow(retryButton)
  useKeepEventsFromFlow(actions)
  useKeepEventsFromFlow(orphanList)
  const preview = useFileNodePreview(
    boardId,
    item.id,
    snapshot ? { kind: 'asset', assetId: snapshot.assetId } : null,
    retry
  )
  const pins = useMemo(
    () => canvasBrowserPins(items, item.id).map((pin, index) => ({ pin, index })),
    [items, item.id]
  )
  const visiblePins = pins.filter(({ pin }) => showResolved || !pin.resolved)
  const canDraw = !item.locked && preview.kind === 'image'
  const unplacedPins =
    preview.kind === 'image' ? visiblePins.filter(({ pin }) => pin.pageRef.orphaned) : visiblePins
  const outdated = !!page?.url && !!snapshot && redactCanvasBrowserUrl(page.url) !== item.url
  useEffect(() => {
    if (!viewport) {
      return
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) {
        const { width, height } = entry.contentRect
        setSize((current) =>
          current.width === width && current.height === height ? current : { width, height }
        )
      }
    })
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [viewport])
  const fit = snapshot ? Math.min(size.width / snapshot.width, size.height / snapshot.height) : 0
  const status =
    !targetKind || offline
      ? t('canvas.browser.hostUnavailable', 'Browser host unavailable')
      : !page
        ? t('canvas.browser.tabClosed', 'Browser tab closed')
        : outdated
          ? t('canvas.browser.outdated', 'Outdated')
          : null
  const title = item.title || item.url || t('canvas.browser.title', 'Browser')
  return (
    <div
      data-canvas-browser={item.id}
      className={cn(
        'flex size-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card text-card-foreground shadow-xs',
        selected && 'ring-2 ring-ring'
      )}
    >
      {!item.locked ? (
        <NodeResizeHandles
          nodeId={item.id}
          rev={item.rev}
          selected={selected && !drawing && !selection}
        />
      ) : null}
      <div className="flex min-w-0 items-start gap-2 px-3 py-2">
        <Globe aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium" title={title}>
            {title}
          </div>
          {item.url ? (
            <div className="truncate text-xs text-muted-foreground" title={item.url}>
              {item.url}
            </div>
          ) : null}
        </div>
        <div ref={setActions} className="flex shrink-0" data-canvas-node-controls>
          {canDraw ? (
            <Button
              size="icon-sm"
              variant={drawing ? 'secondary' : 'ghost'}
              aria-label={t('canvas.browser.markPin', 'Mark an area')}
              title={t('canvas.browser.markPin', 'Mark an area')}
              aria-pressed={drawing}
              onClick={() => {
                setSelection(undefined)
                setDrawing(!drawing)
              }}
            >
              <Pin className="size-4" />
            </Button>
          ) : null}
        </div>
      </div>
      <div
        ref={setViewport}
        className="relative flex min-h-0 flex-1 items-center justify-center bg-muted"
      >
        {snapshot && preview.kind === 'image' ? (
          <div
            className="relative"
            style={{ width: snapshot.width * fit, height: snapshot.height * fit }}
          >
            <img
              className="size-full"
              draggable={false}
              alt={title}
              src={`data:image/png;base64,${preview.contentBase64}`}
            />
            {drawing || selection
              ? null
              : visiblePins.map(({ pin, index }) => {
                  if (pin.pageRef.orphaned) {
                    return null
                  }
                  const { x, y, w, h } = pin.pageRef.rect
                  const center = (start: number, size: number, max: number) =>
                    (Math.max(start, 0) + Math.min(start + size, max)) / 2 / max
                  return (
                    <BrowserPinMarker
                      key={pin.id}
                      boardId={boardId}
                      pin={pin}
                      index={index}
                      position={{
                        x: center(x, w, snapshot.width),
                        y: center(y, h, snapshot.height)
                      }}
                    />
                  )
                })}
            {drawing && canDraw ? (
              <BrowserPinDrawing
                onCancel={() => setDrawing(false)}
                onSelect={(rect) => {
                  setSelection(rect)
                  setDrawing(false)
                }}
              />
            ) : null}
          </div>
        ) : (
          <div role="status" className="flex items-center gap-2 px-3 text-xs text-muted-foreground">
            {!snapshot ? (
              t('canvas.browser.noSnapshot', 'No snapshot saved')
            ) : preview.kind === 'loading' ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                {t('canvas.browser.loadingPreview', 'Loading snapshot')}
              </>
            ) : (
              <>
                {t('canvas.browser.noPreview', 'Snapshot preview unavailable')}
                <Button
                  ref={setRetryButton}
                  data-canvas-node-controls
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('canvas.browser.retryPreview', 'Retry preview')}
                  onClick={() => setRetry((n) => n + 1)}
                >
                  <RefreshCw className="size-4" />
                </Button>
              </>
            )}
          </div>
        )}
      </div>
      {selection && snapshot && canDraw ? (
        <BrowserPinComposer
          boardId={boardId}
          browser={item}
          snapshot={snapshot}
          selection={selection}
          onClose={() => setSelection(undefined)}
        />
      ) : null}
      {unplacedPins.length ? (
        <div
          ref={setOrphanList}
          data-canvas-node-controls
          className="scrollbar-sleek flex items-center gap-1 overflow-x-auto px-2 py-1 text-xs text-muted-foreground"
        >
          <span className="shrink-0">
            {preview.kind === 'image'
              ? t('canvas.browser.unplacedPins', 'Unplaced pins')
              : t('canvas.browser.allPins', 'Pins')}
          </span>
          {unplacedPins.map(({ pin, index }) => (
            <BrowserPinMarker key={pin.id} boardId={boardId} pin={pin} index={index} />
          ))}
        </div>
      ) : null}
      {snapshot || status ? (
        <div className="flex justify-between gap-2 border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
          {snapshot ? (
            <time>{new Date(snapshot.capturedAt).toLocaleString(locale)}</time>
          ) : (
            <span />
          )}
          {status ? <span role="status">{status}</span> : null}
        </div>
      ) : null}
    </div>
  )
}
